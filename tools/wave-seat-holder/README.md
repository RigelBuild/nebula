# wave-seat-holder

A Go CLI that runs each agent process in its own tmux server, managed by a
transient systemd user unit. It embeds `seat.conf` and writes it, mode 0600, into
the seat's socket directory before launch, so it needs no share directory. Zellij
panes attach to the tmux session and can be restarted without stopping the
agent.

```sh
wave-seat-holder start --name <name> -- <command> [args...]
wave-seat-holder attach --name <name> [--read-only]
wave-seat-holder interrupt --name <name>
wave-seat-holder list --json
```

`start` prints the holder and agent process IDs on success. It returns exit code
4 when the named unit or socket is already live. Seat sockets are stored under
`$WAVE_SEAT_SOCKET_DIR`, or `$XDG_RUNTIME_DIR/cotal-seats` by default. The unit
name prefix and slice can be changed with `WAVE_SEAT_UNIT_PREFIX` and
`WAVE_SEAT_SLICE`.
Socket paths may be at most 103 bytes on Darwin and 107 bytes on Linux.

A seat socket counts as dead only when it is missing or refuses the connection. On any other
probe error `list --json` exits 1 and names the socket, and `start` refuses to start over it.

A launcher that dies at once has the last 20 pane lines captured; up to 10 non-blank lines go to the holder's stderr, which the journal keeps.

## Runtime selection and QA launch configuration

`start` reads the seat's runtime from a seat-list file. `WAVE_SEATS_PATH` sets
that file's path; when it is unset, the holder uses
`$HOME/agents/state/wave-seats.json`. If `WAVE_SEATS_PATH` is unset and `HOME`
is unset or empty, `start` fails closed because it cannot resolve the default
path. An explicitly empty `WAVE_SEATS_PATH` fails before the file is read:
`start` exits non-zero with one error line naming `WAVE_SEATS_PATH`, and no
seat is launched.

The runtime is `dev` when the file is absent, the seat has no entry, or the
entry omits a runtime. A seat list that cannot be read or parsed fails closed:
the holder does not launch. The supported runtime values are `dev` and `qa`;
any other runtime value, or a runtime that is not a string, also fails closed.

A `qa` runtime needs two configuration inputs, both non-empty:

- `WAVE_SEAT_RUNTIME_ENDPOINT`: the runtime endpoint.
- `WAVE_SEAT_RUNTIME_TOKEN_PATH`: the path to the runtime token file.

If either is missing or blank, the holder fails before launch. On a `qa` start
only, the holder sets `RIGEL_SERVER` from the endpoint and `RIGEL_TOKEN_FILE`
from the token path in the launch environment, adding or replacing each. The
holder passes the token path and never reads the token's contents. A `dev`
start leaves the launch environment unchanged.

The real-tmux teardown test uses `WAVE_SEAT_TEST_TMUX` as the tmux binary, or `tmux` on PATH, and skips when neither is set.
