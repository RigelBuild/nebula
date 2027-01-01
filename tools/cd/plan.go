// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"cuelang.org/go/cue"
	"cuelang.org/go/cue/cuecontext"
	"go.yaml.in/yaml/v3"
)

const (
	manifestFile = "release-manifest.json"
	workflowFile = ".github/workflows/cd.yaml"
)

// Artifact kinds in component.cue. kindGo is built with go build in the project
// directory; kindNix is built with nix build .#<attr> in the project directory.
// kindClosure is a whole nix store closure, built with nix build .#<attr>; it
// names no binaries.
const (
	kindGo      = "binary"
	kindNix     = "nix"
	kindClosure = "closure"
)

var errNotDescendant = errors.New("HEAD does not descend from the previous release source")
var (
	errNixAttr       = errors.New("nix artifact needs an attr")
	errNixFlake      = errors.New("nix artifact project has no flake.nix")
	errUnknownSystem = errors.New("artifact names an unknown release system")
	errRuntimeNotNix = errors.New("runtimeDeps needs a nix artifact")
	errNameClash     = errors.New("image and package share a name")
	errVersionDrift  = errors.New("rigel-version differs from release.base")
	errMainNotGo     = errors.New("main needs a go artifact")
	errMainPath      = errors.New("main must be a path inside the project")
	errNixWindows    = errors.New("nix artifact cannot name windows-amd64")
	errNoRepoSlug    = errors.New("GITHUB_REPOSITORY is empty; cannot check GitHub Releases")
)

var errNoWorkflowGoVersion = errors.New("CD workflow has no readable Go version for the binary build")

var (
	errClosureAttr     = errors.New("closure artifact needs an attr")
	errClosureBinaries = errors.New("closure artifact cannot name binaries")
	errClosureWindows  = errors.New("closure artifact cannot name windows-amd64")
)

// defaultSystems are the release systems an artifact gets when it names none.
// windowsAMD64 is opt-in: an artifact must name it in systems.
var defaultSystems = []string{"x86_64-linux", "aarch64-linux", "aarch64-darwin"}

const windowsAMD64 = "windows-amd64"

// releaseSystems is every system a Release can ship, the default set plus
// the opt-in ones. An artifact's systems must come from this list.
var releaseSystems = append(slices.Clone(defaultSystems), windowsAMD64)

// Binary is one releasable binary package declared by a tool's component.cue.
type Binary struct {
	Package string `json:"package"`
	Project string `json:"project"`
	Version string `json:"version"`
	// Kind is how CD builds the package: kindGo, kindNix or kindClosure.
	Kind string `json:"kind"`
	// Attr is the flake attribute a kindNix or kindClosure package builds: nix build .#<attr>.
	Attr string `json:"attr,omitempty"`
	// Main is the package a Go artifact builds: "." or ./<dir>, relative to the project.
	Main string `json:"main,omitempty"`
	// UpstreamRev is the imported upstream commit, for forks only.
	UpstreamRev string   `json:"upstreamRev,omitempty"`
	Binaries    []string `json:"binaries"`
	// RuntimeDeps lists the sonames a declared-runtime nix artifact may link.
	RuntimeDeps []string `json:"runtimeDeps,omitempty"`
	// Systems limits the artifact to these release systems. Empty means all.
	Systems []string `json:"systems,omitempty"`
}

// Plan is the batch job's build plan and the previous Release it builds on.
type Plan struct {
	Source      string          `json:"source"`
	PreviousTag string          `json:"previousTag,omitempty"`
	Previous    json.RawMessage `json:"previous,omitempty"`
	Projects    []string        `json:"projects"`
	Binaries    []Binary        `json:"binaries"`
	Build       []string        `json:"build"`
	// NotBuilt lists binary packages CD has no build step for (no go.mod). They
	// are not tested, built, held or put in the manifest; the notes list them.
	NotBuilt []string `json:"notBuilt"`
	// Images lists every container image; BuildImages names the ones whose
	// project changed. The rest are re-tagged at their previous digest.
	Images      []ImageSpec `json:"images"`
	BuildImages []string    `json:"buildImages"`
}

// workflowGoVersion reads the batch pin because that job builds the release binaries.
func workflowGoVersion(ctx context.Context, repo, rev string) (string, error) {
	data, err := git(ctx, repo, "show", rev+":"+workflowFile)
	if err != nil {
		return "", fmt.Errorf("read %s at %s: %w", workflowFile, rev, err)
	}
	var workflow struct {
		Jobs struct {
			Batch struct {
				Steps []struct {
					Uses string `yaml:"uses"`
					With struct {
						GoVersion string `yaml:"go-version"`
					} `yaml:"with"`
				} `yaml:"steps"`
			} `yaml:"batch"`
		} `yaml:"jobs"`
	}
	if err := yaml.Unmarshal([]byte(data), &workflow); err != nil {
		return "", fmt.Errorf("parse %s at %s: %w", workflowFile, rev, err)
	}

	version := ""
	for _, step := range workflow.Jobs.Batch.Steps {
		if !strings.HasPrefix(step.Uses, "actions/setup-go@") {
			continue
		}
		if version != "" || strings.TrimSpace(step.With.GoVersion) == "" {
			return "", fmt.Errorf("%w: %s", errNoWorkflowGoVersion, rev)
		}
		version = strings.TrimSpace(step.With.GoVersion)
	}
	if version == "" {
		return "", fmt.Errorf("%w: %s", errNoWorkflowGoVersion, rev)
	}
	return version, nil
}

func makePlan(ctx context.Context, repo string) (Plan, error) {
	head, err := git(ctx, repo, "rev-parse", "HEAD")
	if err != nil {
		return Plan{}, err
	}
	all, err := listProjects(repo)
	if err != nil {
		return Plan{}, err
	}
	listed, err := listBinaries(repo)
	if err != nil {
		return Plan{}, err
	}
	p := Plan{Source: head, NotBuilt: []string{}}
	var binaries []Binary
	notBuiltProjects := map[string]bool{}
	for _, b := range listed {
		if b.Kind == kindNix || b.Kind == kindClosure {
			binaries = append(binaries, b)
			continue
		}
		if _, err := os.Stat(filepath.Join(repo, b.Project, "go.mod")); err != nil {
			if !errors.Is(err, os.ErrNotExist) {
				return Plan{}, err
			}
			p.NotBuilt = append(p.NotBuilt, b.Package)
			notBuiltProjects[b.Project] = true
			continue
		}
		binaries = append(binaries, b)
	}
	p.Binaries = binaries
	if p.Images, err = listImages(repo); err != nil {
		return Plan{}, err
	}
	if err = checkNameClash(listed, p.Images); err != nil {
		return Plan{}, err
	}
	all = slices.DeleteFunc(all, func(project string) bool { return notBuiltProjects[project] })

	tag, prev, raw, err := newestRelease(ctx, repo)
	if err != nil {
		return Plan{}, err
	}
	if tag == "" {
		p.Projects = all
	} else {
		p.PreviousTag = tag
		p.Previous = json.RawMessage(raw)
		ok, err := isAncestor(ctx, repo, prev.Source, head)
		if err != nil {
			return Plan{}, err
		}
		if !ok {
			return Plan{}, fmt.Errorf("%w: %s is not an ancestor of %s", errNotDescendant, prev.Source, head)
		}
		goVersion, err := workflowGoVersion(ctx, repo, prev.Source)
		if err != nil {
			return Plan{}, err
		}
		headGoVersion, err := workflowGoVersion(ctx, repo, head)
		if err != nil {
			return Plan{}, err
		}
		changed, err := git(ctx, repo, "diff", "--name-only", prev.Source, head)
		if err != nil {
			return Plan{}, err
		}
		set := map[string]bool{}
		for _, file := range lines(changed) {
			if project, ok := projectOf(file); ok && slices.Contains(all, project) {
				set[project] = true
			}
		}
		if goVersion != headGoVersion {
			for _, binary := range binaries {
				if binary.Kind == kindGo {
					set[binary.Project] = true
				}
			}
		}
		for _, held := range prev.Held {
			if project := projectOfPackage(binaries, held); project != "" {
				set[project] = true
			} else if i := slices.IndexFunc(p.Images, func(i ImageSpec) bool { return i.Name == held }); i >= 0 {
				set[p.Images[i].Project] = true
			}
		}
		for project := range set {
			p.Projects = append(p.Projects, project)
		}
		sort.Strings(p.Projects)
	}
	if p.Projects == nil {
		p.Projects = []string{}
	}
	p.Build = []string{}
	for _, b := range binaries {
		if slices.Contains(p.Projects, b.Project) {
			p.Build = append(p.Build, b.Package)
		}
	}
	p.BuildImages = []string{}
	for _, i := range p.Images {
		if slices.Contains(p.Projects, i.Project) {
			p.BuildImages = append(p.BuildImages, i.Name)
		}
	}
	if p.Images == nil {
		p.Images = []ImageSpec{}
	}
	return p, nil
}

// checkNameClash fails when an image shares a name with a binary package. The
// Release keeps both kinds of name in one held list, so a shared name is ambiguous.
func checkNameClash(binaries []Binary, images []ImageSpec) error {
	for _, i := range images {
		if slices.ContainsFunc(binaries, func(b Binary) bool { return b.Package == i.Name }) {
			return fmt.Errorf("%w: %s", errNameClash, i.Name)
		}
	}
	return nil
}

// projectOf maps a repository path to its tools/<name> or forks/<name> project.
func projectOf(file string) (string, bool) {
	parts := strings.SplitN(file, "/", 3)
	if len(parts) < 3 || (parts[0] != "tools" && parts[0] != "forks") {
		return "", false
	}
	return parts[0] + "/" + parts[1], true
}

// projectOfPackage resolves a held name: a package of a binary, or a project path.
func projectOfPackage(binaries []Binary, name string) string {
	for _, b := range binaries {
		if b.Package == name {
			return b.Project
		}
	}
	if _, ok := projectOf(name + "/x"); ok {
		return name
	}
	return ""
}

// listProjects returns every tools/* and forks/* directory with a moon.yml.
func listProjects(repo string) ([]string, error) {
	var out []string
	for _, root := range []string{"tools", "forks"} {
		matches, err := filepath.Glob(filepath.Join(repo, root, "*", "moon.yml"))
		if err != nil {
			return nil, err
		}
		for _, m := range matches {
			out = append(out, path.Join(root, filepath.Base(filepath.Dir(m))))
		}
	}
	sort.Strings(out)
	return out, nil
}

// componentArtifact is one artifact of a component.cue release.
type componentArtifact struct {
	Kind        string   `json:"kind"`
	Attr        string   `json:"attr"`
	Binaries    []string `json:"binaries"`
	RuntimeDeps []string `json:"runtimeDeps"`
	Systems     []string `json:"systems"`
	Main        string   `json:"main"`
}

type component struct {
	Release struct {
		Base      string                       `json:"base"`
		Artifacts map[string]componentArtifact `json:"artifacts"`
	} `json:"release"`
}

// listBinaries reads every tools/*/component.cue and forks/*/component.cue
// artifact of kind "binary". A fork's upstreamRev comes from its upstream.json.
func listBinaries(repo string) ([]Binary, error) {
	var matches []string
	for _, root := range []string{"tools", "forks"} {
		found, err := filepath.Glob(filepath.Join(repo, root, "*", "component.cue"))
		if err != nil {
			return nil, err
		}
		matches = append(matches, found...)
	}
	ctx := cuecontext.New()
	var out []Binary
	for _, m := range matches {
		bins, err := componentBinaries(ctx, m)
		if err != nil {
			return nil, err
		}
		out = append(out, bins...)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Package < out[j].Package })
	return out, nil
}

// componentBinaries decodes one component.cue and returns its binary artifacts.
func componentBinaries(ctx *cue.Context, m string) ([]Binary, error) {
	data, err := os.ReadFile(m)
	if err != nil {
		return nil, err
	}
	var c component
	if err := ctx.CompileBytes(data).Decode(&c); err != nil {
		return nil, fmt.Errorf("decode %s: %w", m, err)
	}
	project := path.Join(filepath.Base(filepath.Dir(filepath.Dir(m))), filepath.Base(filepath.Dir(m)))
	if err := checkRigelVersion(filepath.Dir(m), project, c.Release.Base); err != nil {
		return nil, err
	}
	upstreamRev := ""
	if strings.HasPrefix(project, "forks/") {
		if upstreamRev, err = readUpstreamRev(filepath.Join(filepath.Dir(m), "upstream.json")); err != nil {
			return nil, err
		}
	}
	var out []Binary
	for name, a := range c.Release.Artifacts {
		if err := checkSystems(m, name, a.Kind, a.Systems); err != nil {
			return nil, err
		}
		if a.Kind != kindGo && a.Kind != kindNix && a.Kind != kindClosure {
			continue
		}
		b, err := binaryFor(m, name, c.Release.Base, project, upstreamRev, a)
		if err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, nil
}

// binaryFor validates one binary artifact and returns its plan entry. The checks
// are the ones listBinaries always made, in the same order.
func binaryFor(m, name, base, project, upstreamRev string, a componentArtifact) (Binary, error) {
	if a.Kind == kindClosure {
		if base == "" {
			return Binary{}, fmt.Errorf("%s: closure artifact %q needs release.base", m, name)
		}
		if a.Attr == "" {
			return Binary{}, fmt.Errorf("%w: %s: artifact %q", errClosureAttr, m, name)
		}
		if len(a.Binaries) > 0 {
			return Binary{}, fmt.Errorf("%w: %s: artifact %q", errClosureBinaries, m, name)
		}
		if _, err := os.Stat(filepath.Join(filepath.Dir(m), "flake.nix")); err != nil {
			return Binary{}, fmt.Errorf("%w: %s: %w", errNixFlake, m, err)
		}
		if len(a.RuntimeDeps) > 0 {
			return Binary{}, fmt.Errorf("%w: %s: artifact %q", errRuntimeNotNix, m, name)
		}
		if a.Main != "" {
			return Binary{}, fmt.Errorf("%w: %s: artifact %q", errMainNotGo, m, name)
		}
		return Binary{Package: name, Project: project, Version: base, Kind: kindClosure, Attr: a.Attr, UpstreamRev: upstreamRev, Systems: a.Systems}, nil
	}
	if base == "" || len(a.Binaries) == 0 {
		return Binary{}, fmt.Errorf("%s: binary artifact %q needs release.base and binaries", m, name)
	}
	if a.Kind == kindNix {
		if a.Attr == "" {
			return Binary{}, fmt.Errorf("%w: %s: artifact %q", errNixAttr, m, name)
		}
		if _, err := os.Stat(filepath.Join(filepath.Dir(m), "flake.nix")); err != nil {
			return Binary{}, fmt.Errorf("%w: %s: %w", errNixFlake, m, err)
		}
	} else if len(a.RuntimeDeps) > 0 {
		return Binary{}, fmt.Errorf("%w: %s: artifact %q", errRuntimeNotNix, m, name)
	}
	if a.Kind == kindNix && a.Main != "" {
		return Binary{}, fmt.Errorf("%w: %s: artifact %q", errMainNotGo, m, name)
	}
	mainPkg := ""
	if a.Kind == kindGo {
		var err error
		if mainPkg, err = mainPackage(a.Main); err != nil {
			return Binary{}, fmt.Errorf("%s: artifact %q: %w", m, name, err)
		}
	}
	return Binary{Package: name, Project: project, Version: base, Kind: a.Kind, Attr: a.Attr, UpstreamRev: upstreamRev, Binaries: a.Binaries, RuntimeDeps: a.RuntimeDeps, Systems: a.Systems, Main: mainPkg}, nil
}

// checkSystems fails an artifact that names a system outside releaseSystems, or
// names windows-amd64 on a nix or closure artifact. A nix build has no Windows target, so
// that name is refused at plan time.
func checkSystems(m, name, kind string, systems []string) error {
	for _, s := range systems {
		if !slices.Contains(releaseSystems, s) {
			return fmt.Errorf("%w: %s: artifact %q names %q", errUnknownSystem, m, name, s)
		}
		if kind == kindNix && s == windowsAMD64 {
			return fmt.Errorf("%w: %s: artifact %q", errNixWindows, m, name)
		}
		if kind == kindClosure && s == windowsAMD64 {
			return fmt.Errorf("%w: %s: artifact %q", errClosureWindows, m, name)
		}
	}
	return nil
}

// mainPackage returns the package argument a Go build passes for a Go artifact.
// The declared path is relative to the project; "" means the project root.
func mainPackage(declared string) (string, error) {
	clean := path.Clean(declared)
	if !filepath.IsLocal(clean) {
		return "", fmt.Errorf("%w: %q", errMainPath, declared)
	}
	if clean == "." {
		return ".", nil
	}
	return "./" + clean, nil
}

func readUpstreamRev(file string) (string, error) {
	data, err := os.ReadFile(file)
	if err != nil {
		return "", err
	}
	var u struct {
		Commit string `json:"commit"`
	}
	if err := json.Unmarshal(data, &u); err != nil {
		return "", fmt.Errorf("decode %s: %w", file, err)
	}
	if u.Commit == "" {
		return "", fmt.Errorf("%s has no commit", file)
	}
	return u.Commit, nil
}

// releaseExists reports whether GitHub has a Release for tag in the repository
// slug. Tests replace it; production uses ghReleaseExists.
var releaseExists = ghReleaseExists

// ghReleaseExists asks gh for the Release of tag. Only "release not found" means
// the tag is unpublished. Every other failure, such as bad credentials or a
// network error, is returned, so a lookup error never reads as unpublished.
func ghReleaseExists(ctx context.Context, slug, tag string) (bool, error) {
	command := exec.CommandContext(ctx, "gh", "release", "view", tag, "--repo", slug, "--json", "tagName") //nolint:gosec // Fixed binary, no shell.
	var stderr bytes.Buffer
	command.Stderr = &stderr
	if err := command.Run(); err != nil {
		if strings.Contains(stderr.String(), "release not found") {
			return false, nil
		}
		return false, fmt.Errorf("gh release view %s: %w: %s", tag, err, strings.TrimSpace(stderr.String()))
	}
	return true, nil
}

// releaseSlug returns the GitHub repository whose Releases the planner checks.
// GitHub Actions sets GITHUB_REPOSITORY on every run; an empty value fails, never a guess.
func releaseSlug() (string, error) {
	slug := os.Getenv("GITHUB_REPOSITORY")
	if slug == "" {
		return "", errNoRepoSlug
	}
	return slug, nil
}

// newestTags returns the nebula-* tags, newest first, whether or not they have a Release.
func newestTags(ctx context.Context, repo string) ([]string, error) {
	tags, err := git(ctx, repo, "tag", "--list", "nebula-*", "--sort=-v:refname")
	if err != nil {
		return nil, err
	}
	return lines(tags), nil
}

// manifestAt reads the release manifest committed at tag, and its raw bytes.
func manifestAt(ctx context.Context, repo, tag string) (Manifest, string, error) {
	raw, err := git(ctx, repo, "show", tag+":"+manifestFile)
	if err != nil {
		return Manifest{}, "", err
	}
	var m Manifest
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return Manifest{}, "", fmt.Errorf("decode %s manifest: %w", tag, err)
	}
	return m, raw, nil
}

// newestRelease returns the newest nebula-* tag that has a GitHub Release, with
// its manifest and the raw manifest, or "" with no published tag. A tag with no
// Release is an attempt that has not finished, so it is skipped.
func newestRelease(ctx context.Context, repo string) (string, Manifest, string, error) {
	tags, err := newestTags(ctx, repo)
	if err != nil || len(tags) == 0 {
		return "", Manifest{}, "", err
	}
	slug, err := releaseSlug()
	if err != nil {
		return "", Manifest{}, "", err
	}
	for _, tag := range tags {
		published, err := releaseExists(ctx, slug, tag)
		if err != nil {
			return "", Manifest{}, "", err
		}
		if !published {
			continue
		}
		m, raw, err := manifestAt(ctx, repo, tag)
		if err != nil {
			return "", Manifest{}, "", err
		}
		return tag, m, raw, nil
	}
	return "", Manifest{}, "", nil
}

func writeJSON(out string, stdout io.Writer, v any) error {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if out == "" {
		_, err = stdout.Write(data)
		return err
	}
	return os.WriteFile(out, data, 0o644)
}
