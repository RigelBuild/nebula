package main

import (
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	yaml "go.yaml.in/yaml/v3"
)

const (
	testRepo   = "../.."
	testSrcDir = testRepo + "/" + forkWorkflowDir
	testOutDir = testRepo + "/.github/workflows"
)

// TestCheckedInWorkflowsMatchGenerator proves the checked-in root workflows are
// exactly what the generator produces from the current fork source.
func TestCheckedInWorkflowsMatchGenerator(t *testing.T) {
	for _, g := range generated {
		want, err := g.render(readFile(t, filepath.Join(testSrcDir, g.source)))
		if err != nil {
			t.Fatal(err)
		}
		if got := readFile(t, filepath.Join(testOutDir, g.name)); got != want {
			t.Errorf("%s is stale; regenerate with: go -C tools/cotal-workflow run .", g.name)
		}
	}
}

func TestGenerationIsDeterministic(t *testing.T) {
	first, second := t.TempDir(), t.TempDir()
	if err := generate(testSrcDir, first); err != nil {
		t.Fatal(err)
	}
	if err := generate(testSrcDir, second); err != nil {
		t.Fatal(err)
	}
	for _, g := range generated {
		if readFile(t, filepath.Join(first, g.name)) != readFile(t, filepath.Join(second, g.name)) {
			t.Errorf("%s differs between two runs", g.name)
		}
	}
}

func TestRootTriggersScopedToFork(t *testing.T) {
	on := mapOf(t, loadYAML(t, filepath.Join(testOutDir, ciName))["on"], "on")
	want := triggerPaths()
	for _, event := range []string{"pull_request", "push"} {
		body := mapOf(t, on[event], event)
		if got := stringsOf(t, body["paths"], event+" paths"); !slices.Equal(got, want) {
			t.Errorf("%s paths = %q, want %q", event, got, want)
		}
	}
	if !slices.Contains(want, forkDir+"/**") {
		t.Errorf("trigger paths %q do not include %s/**", want, forkDir)
	}
	srcOn := mapOf(t, loadYAML(t, filepath.Join(testSrcDir, ciSource))["on"], "source on")
	if !reflect.DeepEqual(on["workflow_dispatch"], srcOn["workflow_dispatch"]) {
		t.Errorf("workflow_dispatch = %v, want source %v", on["workflow_dispatch"], srcOn["workflow_dispatch"])
	}
}

// TestLocalReusableWorkflowsResolve proves every local reusable-workflow call
// names a generated file under the root .github/workflows.
func TestLocalReusableWorkflowsResolve(t *testing.T) {
	names := make([]string, 0, len(generated))
	for _, g := range generated {
		names = append(names, g.name)
	}
	refs := 0
	for _, g := range generated {
		for id, job := range jobsOf(t, loadYAML(t, filepath.Join(testOutDir, g.name))) {
			uses, ok := job["uses"].(string)
			if !ok || !strings.HasPrefix(uses, "./") {
				continue
			}
			refs++
			rel := strings.TrimPrefix(uses, "./")
			if filepath.Dir(rel) != ".github/workflows" || !slices.Contains(names, filepath.Base(rel)) {
				t.Errorf("%s job %s: %s is not a generated root workflow", g.name, id, uses)
				continue
			}
			if _, err := os.Stat(filepath.Join(testRepo, rel)); err != nil {
				t.Errorf("%s job %s: %s does not resolve: %v", g.name, id, uses, err)
			}
		}
	}
	if refs == 0 {
		t.Fatal("no local reusable workflow reference found; the rewrite would be inert")
	}
}

// TestJobGraphPreserved proves the generated CI keeps the fork's job ids, needs,
// matrices, and conditions.
func TestJobGraphPreserved(t *testing.T) {
	src := jobsOf(t, loadYAML(t, filepath.Join(testSrcDir, ciSource)))
	out := jobsOf(t, loadYAML(t, filepath.Join(testOutDir, ciName)))
	if got, want := slices.Sorted(maps.Keys(out)), slices.Sorted(maps.Keys(src)); !slices.Equal(got, want) {
		t.Fatalf("job ids = %q, want %q", got, want)
	}
	for id, s := range src {
		for _, key := range []string{"name", "needs", "if", "strategy", "with", "timeout-minutes", "runs-on"} {
			if !reflect.DeepEqual(s[key], out[id][key]) {
				t.Errorf("job %s %s = %v, want %v", id, key, out[id][key], s[key])
			}
		}
	}
}

func TestJobDefaultsNeedRootCheckout(t *testing.T) {
	const checkout = "      - uses: actions/checkout@v6\n"
	const run = "      - name: Run\n        run: pwd\n"
	const rootJob = "  other:\n    runs-on: ubuntu-latest\n    steps:\n" + checkout + run
	tests := []struct {
		name  string
		steps string
		want  bool
	}{
		{name: "no checkout", steps: run, want: false},
		{name: "checkout before run", steps: checkout + run, want: true},
		{name: "checkout after run", steps: run + checkout, want: false},
		{name: "subdirectory checkout", steps: checkout + "        with:\n          path: src\n" + run, want: false},
		{name: "explicit root path", steps: checkout + "        with:\n          path: .\n" + run, want: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// The second job always matches, so the no-match error cannot fire.
			in := "jobs:\n  job:\n    runs-on: ubuntu-latest\n    steps:\n" + tt.steps + "\n" + rootJob
			lines, err := jobDefaults(splitLines(in))
			if err != nil {
				t.Fatal(err)
			}
			doc := map[string]any{}
			if err := yaml.Unmarshal([]byte(strings.Join(lines, "\n")), &doc); err != nil {
				t.Fatal(err)
			}
			jobs := jobsOf(t, doc)
			if _, got := jobs["job"]["defaults"]; got != tt.want {
				t.Errorf("job has defaults = %v, want %v", got, tt.want)
			}
			if _, got := jobs["other"]["defaults"]; !got {
				t.Error("job with a root checkout lost its defaults")
			}
		})
	}
}

func TestJobDefaultsFailsWithoutMatch(t *testing.T) {
	in := "jobs:\n  job:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pwd\n"
	if _, err := jobDefaults(splitLines(in)); err == nil {
		t.Error("jobDefaults matched nothing but returned no error")
	}
}

// TestSmokeSeatCgroupOnShardOneOnly proves the smoke job runs the delegated seat
// cgroup step on matrix shard 1 and on no other shard, and keeps the shard matrix.
func TestSmokeSeatCgroupOnShardOneOnly(t *testing.T) {
	smoke, ok := jobsOf(t, loadYAML(t, filepath.Join(testOutDir, ciName)))["smoke"]
	if !ok {
		t.Fatal("smoke job not found")
	}
	strategy := mapOf(t, smoke["strategy"], "smoke strategy")
	matrix := mapOf(t, strategy["matrix"], "smoke matrix")
	if got := matrix["shard"]; !reflect.DeepEqual(got, []any{0, 1, 2, 3}) {
		t.Errorf("smoke matrix shard = %v, want [0 1 2 3]", got)
	}
	steps, ok := smoke["steps"].([]any)
	if !ok {
		t.Fatalf("smoke steps is %T, want a list", smoke["steps"])
	}
	var cgroup []map[string]any
	for _, raw := range steps {
		entry := mapOf(t, raw, "smoke step")
		if run, _ := entry["run"].(string); strings.Contains(run, "smoke:seat-cgroup") {
			cgroup = append(cgroup, entry)
		}
	}
	if len(cgroup) != 1 {
		t.Fatalf("smoke job has %d seat cgroup steps, want 1", len(cgroup))
	}
	if got := cgroup[0]["if"]; got != "${{ matrix.shard == 1 }}" {
		t.Errorf("seat cgroup step if = %v, want shard 1 only", got)
	}
	run, _ := cgroup[0]["run"].(string)
	for _, want := range []string{"COTAL_SEAT_CGROUP_DELEGATED=1", "COTAL_SEAT_CGROUP_REQUIRE=1", "COTAL_SEAT_SMOKE_AGENT_UID="} {
		if !strings.Contains(run, want) {
			t.Errorf("seat cgroup step run lacks %q", want)
		}
	}
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func loadYAML(t *testing.T, path string) map[string]any {
	t.Helper()
	doc := map[string]any{}
	if err := yaml.Unmarshal([]byte(readFile(t, path)), &doc); err != nil {
		t.Fatalf("%s: %v", path, err)
	}
	return doc
}

func mapOf(t *testing.T, v any, what string) map[string]any {
	t.Helper()
	m, ok := v.(map[string]any)
	if !ok {
		t.Fatalf("%s is %T, want a mapping", what, v)
	}
	return m
}

func stringsOf(t *testing.T, v any, what string) []string {
	t.Helper()
	list, ok := v.([]any)
	if !ok {
		t.Fatalf("%s is %T, want a list", what, v)
	}
	out := make([]string, 0, len(list))
	for _, item := range list {
		s, ok := item.(string)
		if !ok {
			t.Fatalf("%s has %T item, want a string", what, item)
		}
		out = append(out, s)
	}
	return out
}

func jobsOf(t *testing.T, doc map[string]any) map[string]map[string]any {
	t.Helper()
	raw := mapOf(t, doc["jobs"], "jobs")
	jobs := make(map[string]map[string]any, len(raw))
	for id, v := range raw {
		jobs[id] = mapOf(t, v, "job "+id)
	}
	return jobs
}
