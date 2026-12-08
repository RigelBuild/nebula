package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec" //nolint:depguard // Resolves the operator-selected SSH executable.
	"os/signal"
	"syscall"
	"time"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/layout"
	"github.com/RigelBuild/nebula/tools/nemo-move/internal/phase"
	"github.com/RigelBuild/nebula/tools/nemo-move/internal/transfer"
)

func main() {
	os.Exit(runMain())
}

func runMain() int {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		if _, writeErr := fmt.Fprintln(os.Stderr, "nemo-move:", err); writeErr != nil {
			return 2
		}
		return 1
	}
	return 0
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return errors.New("expected gate, probe, lock-journals, verify, inventory, mac, cutover, or restore")
	}
	switch args[0] {
	case "cutover":
		return cutover(ctx, args[1:], cutoverDeps{}, os.Stdout, os.Stderr)
	case "restore":
		return RunRestore(ctx, args[1:], os.Stdout)
	case "gate":
		return gate(ctx, args[1:])
	case "probe":
		return probe(args[1:])
	case "lock-journals":
		return lockJournals(args[1:])
	case "verify":
		return verify(ctx, args[1:])
	case "verify-stream":
		return verifyStream(ctx, args[1:])
	case "verify-as-user":
		if len(args) != 3 {
			return errors.New("verify-as-user requires a root and the layout JSON")
		}
		lay, err := layout.FromJSON(args[2])
		if err != nil {
			return err
		}
		return transfer.VerifyAsUser(ctx, args[1], lay, os.Stdin)
	case "inventory":
		return inventory(ctx, args[1:], transfer.SSHRemote(), os.Stdout)
	case "mac":
		return macCommand(ctx, args[1:], sshRunner, transfer.SSHRemote(), os.Stdout, os.Stderr)
	case "mac-side":
		return macSide(args[1:], os.Stdout)
	case "maint-side":
		return maintSide(args[1:], os.Stdout, "/control")
	default:
		return fmt.Errorf("unknown command %q", args[0])
	}
}

// verifyStream copies a manifest from stdin to a temporary file and verifies the transfer against it.
func verifyStream(ctx context.Context, args []string) error {
	if len(args) != 1 {
		return errors.New("verify-stream requires the layout JSON")
	}
	lay, err := layout.FromJSON(args[0])
	if err != nil {
		return err
	}
	file, err := os.CreateTemp("", "nemo-move-manifest-*.json")
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(file, os.Stdin)
	closeErr := file.Close()
	if err := errors.Join(copyErr, closeErr); err != nil {
		return errors.Join(err, os.Remove(file.Name()))
	}
	return errors.Join(transfer.Verify(ctx, "10000", "/", file.Name(), lay), os.Remove(file.Name()))
}

func lockJournals(args []string) error {
	flags := flag.NewFlagSet("lock-journals", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	dir := flags.String("dir", "", "journal directory")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("lock-journals takes no positional arguments")
	}
	if *dir == "" {
		return errors.New("lock-journals requires --dir")
	}
	return transfer.LockJournals(*dir)
}

func verify(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("verify", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	user := flags.String("as", "", "runtime user")
	root := flags.String("root", "", "extracted transfer root")
	manifest := flags.String("manifest", "", "source manifest")
	inventory := flags.String("inventory", "", "durable-state layout CUE file (required)")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("verify takes no positional arguments")
	}
	if *inventory == "" {
		return errors.New("verify requires --inventory")
	}
	lay, err := layout.Load(*inventory)
	if err != nil {
		return err
	}
	return transfer.Verify(ctx, *user, *root, *manifest, lay)
}

func inventory(ctx context.Context, args []string, remote transfer.Remote, stdout io.Writer) error {
	flags := flag.NewFlagSet("inventory", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	target := flags.String("mac", "", "SSH target user@host")
	sshPath := flags.String("ssh", "", "absolute SSH executable")
	macBinary := flags.String("mac-binary", "", "macOS nemo-move binary")
	source := sourceFlags(flags)
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("inventory takes no positional arguments")
	}
	if *target == "" || *macBinary == "" {
		return errors.New("inventory requires --mac and --mac-binary")
	}
	opts, err := source.check("inventory", *target)
	if err != nil {
		return err
	}
	resolved, err := resolveSSHPath(*sshPath, exec.LookPath)
	if err != nil {
		return err
	}
	if err := transfer.CheckSourceHome(ctx, opts, *target, resolved, remote); err != nil {
		return err
	}
	rows, err := transfer.Inventory(ctx, *target, resolved, *macBinary, remote, opts.Layout)
	writeErr := json.NewEncoder(stdout).Encode(struct {
		Rows []transfer.InventoryRow `json:"rows"`
	}{Rows: rows})
	return errors.Join(err, writeErr)
}

func macCommand(ctx context.Context, args []string, stopRunner commandRunner, remote transfer.Remote, stdout, stderr io.Writer) error {
	if len(args) == 0 {
		return errors.New("mac requires stop or export")
	}
	switch args[0] {
	case "stop":
		return mac(ctx, args, stopRunner)
	case "export":
		flags := flag.NewFlagSet("mac export", flag.ContinueOnError)
		flags.SetOutput(io.Discard)
		target := flags.String("mac", "", "SSH target user@host")
		sshPath := flags.String("ssh", "", "absolute SSH executable")
		macBinary := flags.String("mac-binary", "", "macOS nemo-move binary")
		spoolDir := flags.String("spool-dir", os.TempDir(), "directory for verified archive spool")
		source := sourceFlags(flags)
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		if flags.NArg() != 0 {
			return errors.New("mac export takes no positional arguments")
		}
		if *target == "" || *macBinary == "" {
			return errors.New("mac export requires --mac and --mac-binary")
		}
		opts, err := source.check("mac export", *target)
		if err != nil {
			return err
		}
		resolved, err := resolveSSHPath(*sshPath, exec.LookPath)
		if err != nil {
			return err
		}
		return transfer.ExportToSpool(ctx, opts, *target, resolved, *macBinary, *spoolDir, remote, stdout, stderr)
	default:
		return fmt.Errorf("unknown mac step %q", args[0])
	}
}

// sourceOptions holds the required source account flags and the layout file.
type sourceOptions struct {
	homeRoot  *string
	sshUser   *string
	inventory *string
}

func sourceFlags(flags *flag.FlagSet) sourceOptions {
	return sourceOptions{
		homeRoot:  flags.String("home-root", "", "absolute source home directory (required)"),
		sshUser:   flags.String("ssh-user", "", "SSH user that owns the source home (required)"),
		inventory: flags.String("inventory", "", "durable-state layout CUE file (required)"),
	}
}

// options loads the layout named by --inventory and returns the transfer options.
func (s sourceOptions) options() (transfer.Options, error) {
	if *s.inventory == "" {
		return transfer.Options{}, errors.New("--inventory is required")
	}
	lay, err := layout.Load(*s.inventory)
	if err != nil {
		return transfer.Options{}, err
	}
	return transfer.Options{SourceHome: *s.homeRoot, MacUser: *s.sshUser, Layout: lay}, nil
}

// check requires the source flags and a --mac target whose user is --ssh-user,
// then returns the transfer options with the layout loaded.
func (s sourceOptions) check(command, target string) (transfer.Options, error) {
	if *s.homeRoot == "" || *s.sshUser == "" {
		return transfer.Options{}, fmt.Errorf("%s requires --home-root and --ssh-user", command)
	}
	opts, err := s.options()
	if err != nil {
		return transfer.Options{}, err
	}
	if err := opts.Validate(); err != nil {
		return transfer.Options{}, err
	}
	user, _, err := transfer.SplitSSHTarget(target)
	if err != nil {
		return transfer.Options{}, err
	}
	if user != *s.sshUser {
		return transfer.Options{}, fmt.Errorf("%s requires --mac user %q to match --ssh-user %q", command, user, *s.sshUser)
	}
	return opts, nil
}

func gate(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("gate", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	phasePath := flags.String("phase", defaultPhasePath, "phase file")
	wait := flags.Bool("wait", false, "wait for owner phase")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("gate takes no positional arguments")
	}
	if !*wait {
		return phase.RequireOwner(*phasePath)
	}
	return waitForOwner(ctx, *phasePath, 10*time.Second)
}

func waitForOwner(ctx context.Context, phasePath string, interval time.Duration) error {
	return waitForOwnerObserved(ctx, phasePath, interval, nil)
}

func waitForOwnerObserved(ctx context.Context, phasePath string, interval time.Duration, onBlocked func()) error {
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		if phase.RequireOwner(phasePath) == nil {
			return nil
		}
		if onBlocked != nil {
			onBlocked()
		}
		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}
