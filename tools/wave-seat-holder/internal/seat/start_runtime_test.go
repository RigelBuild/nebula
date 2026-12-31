package seat

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"strings"
	"testing"
)

const (
	startTestSeatListPath = "/home/test/agents/state/wave-seats.json"
	startTestPayloadPath  = "/srv/agent/launch payload.json"
	startTestDevList      = `{"version":2,"seats":[{"name":"seat"}]}`
	startTestQAList       = `{"version":2,"seats":[{"name":"seat","runtime":"qa"}]}`
	startTestPayload      = `{"env":{"EXISTING":"keep"},"unrelated":{"value":17}}`
)

func TestStartReadsNamedSeatRuntime(t *testing.T) {
	tests := []struct {
		name       string
		seatName   string
		list       string
		readErr    error
		config     map[string]string
		defaultEnv bool
		home       string
		homeSet    bool
		emptyPath  bool
		noRead     bool
		wantDev    bool
		wantQA     bool
		wantCode   int
		wantErr    string
		wantLog    string
	}{
		{name: "default runtime is dev", list: startTestDevList, wantDev: true, wantCode: 0},
		{
			name: "explicit QA runtime",
			list: startTestQAList,
			config: map[string]string{
				qaEndpointEnv:  "https://service.example",
				qaTokenPathEnv: "/run/credentials/token",
			},
			wantQA:   true,
			wantCode: 0,
		},
		{name: "malformed list fails closed", list: "{", wantCode: 1, wantErr: `seat "seat"`},
		{name: "unreadable list fails closed", readErr: errors.New("permission denied"), wantCode: 1, wantErr: "permission denied"},
		{name: "generated rproof seat defaults to dev", seatName: "rproof-local-test", list: startTestDevList, wantDev: true, wantCode: 0, wantLog: "seat not listed"},
		{name: "missing list defaults to dev", readErr: fs.ErrNotExist, wantDev: true, wantCode: 0, wantLog: "no seat list"},
		{
			name:      "empty path fails before reading",
			emptyPath: true,
			noRead:    true,
			wantCode:  1,
			wantErr:   waveSeatsPathEnv,
		},
		{
			name:       "missing HOME fails before reading",
			defaultEnv: true,
			homeSet:    false,
			noRead:     true,
			wantCode:   1,
			wantErr:    "HOME must be set to read the seat list",
		},
		{
			name:       "empty HOME fails before reading",
			defaultEnv: true,
			home:       "",
			homeSet:    true,
			noRead:     true,
			wantCode:   1,
			wantErr:    "HOME must be set to read the seat list",
		},
		{
			name:       "default path uses HOME",
			list:       startTestDevList,
			defaultEnv: true,
			home:       "/home/test",
			homeSet:    true,
			wantCode:   0,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fake := testStartFake(fakeOptions{})
			setStartRuntime(fake, test.list)
			setStartEnv(fake, test.config)
			var readCalls int
			if test.defaultEnv {
				baseEnv := fake.deps.Getenv
				fake.deps.Getenv = func(key string) (string, bool) {
					if key == waveSeatsPathEnv {
						return "", false
					}
					if key == "HOME" {
						return test.home, test.homeSet
					}
					return baseEnv(key)
				}
			}
			if test.emptyPath {
				baseEnv := fake.deps.Getenv
				fake.deps.Getenv = func(key string) (string, bool) {
					if key == waveSeatsPathEnv {
						return "", true
					}
					return baseEnv(key)
				}
			}
			if test.noRead {
				readText := fake.deps.Files.ReadText
				fake.deps.Files.ReadText = func(path string) (string, error) {
					readCalls++
					return readText(path)
				}
			}
			if test.readErr != nil {
				readText := fake.deps.Files.ReadText
				fake.deps.Files.ReadText = func(path string) (string, error) {
					if path == startTestSeatListPath {
						return "", test.readErr
					}
					return readText(path)
				}
			}
			var connectCalls int
			if test.noRead {
				connect := fake.deps.Files.Connect
				fake.deps.Files.Connect = func(ctx context.Context, path string) (bool, error) {
					connectCalls++
					return connect(ctx, path)
				}
			}
			seatName := test.seatName
			if seatName == "" {
				seatName = "seat"
			}
			if test.seatName != "" {
				connect := fake.deps.Files.Connect
				connectCalls := 0
				fake.deps.Files.Connect = func(ctx context.Context, path string) (bool, error) {
					if path != "/run/test-seats/"+seatName+".sock" {
						return connect(ctx, path)
					}
					connectCalls++
					return connectCalls > 1, nil
				}
			}

			var logs strings.Builder
			previousLogger := slog.Default()
			slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
			t.Cleanup(func() { slog.SetDefault(previousLogger) })
			code := Run(context.Background(), []string{"start", "--name", seatName, "--", "omp"}, fake.deps)
			assertDeepEqual(t, code, test.wantCode)
			if test.noRead {
				assertDeepEqual(t, readCalls, 0)
				assertDeepEqual(t, fake.mkdirs, []recordedMkdir(nil))
				assertDeepEqual(t, connectCalls, 0)
				assertDeepEqual(t, fake.calls, []recordedCall(nil))
				assertDeepEqual(t, fake.writes, []recordedWrite(nil))
			}

			if test.emptyPath {
				assertDeepEqual(t, len(fake.errors), 1)
				if !strings.Contains(fake.errors[0], waveSeatsPathEnv) {
					t.Fatalf("error = %q, want it to name %s", fake.errors[0], waveSeatsPathEnv)
				}
			}
			if test.wantErr != "" {
				assertContainsLine(t, fake.errors, test.wantErr)
			}
			if test.wantCode != 0 {
				assertDeepEqual(t, fake.calls, []recordedCall(nil))
				assertDeepEqual(t, fake.writes, []recordedWrite(nil))
			}
			if test.wantDev {
				if len(fake.writes) != 1 || fake.writes[0].path == startTestPayloadPath {
					t.Fatalf("Dev runtime writes = %#v, want only seat config", fake.writes)
				}
			}
			if test.wantQA {
				if len(fake.writes) != 2 || fake.writes[0].path != startTestPayloadPath {
					t.Fatalf("QA launch writes = %#v, want payload and seat config", fake.writes)
				}
			}
			if test.seatName != "" && (len(fake.writes) != 1 || !strings.HasSuffix(fake.writes[0].path, "/"+seatName+".conf")) {
				t.Fatalf("generated seat config writes = %#v, want %s.conf", fake.writes, seatName)
			}
			if test.wantLog != "" {
				assertContainsLine(t, []string{logs.String()}, `level=INFO msg="seat runtime defaults to Dev" seat=`+seatName+` reason="`+test.wantLog+`"`)
			} else if logs.Len() != 0 {
				t.Fatalf("logs = %q, want no runtime fallback log", logs.String())
			}
			if test.wantCode == 0 {
				assertDeepEqual(t, fake.errors, []string(nil))
			}
		})
	}
}

func TestStartQARequiresConfiguredEndpointAndTokenPath(t *testing.T) {
	tests := []struct {
		name   string
		config map[string]string
		key    string
	}{
		{name: "missing endpoint", key: qaEndpointEnv},
		{name: "blank endpoint", config: map[string]string{qaEndpointEnv: " "}, key: qaEndpointEnv},
		{name: "missing token path", config: map[string]string{qaEndpointEnv: "https://qa.invalid"}, key: qaTokenPathEnv},
		{name: "blank token path", config: map[string]string{qaEndpointEnv: "https://qa.invalid", qaTokenPathEnv: " "}, key: qaTokenPathEnv},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fake := testStartFake(fakeOptions{})
			setStartRuntime(fake, startTestQAList)
			setStartEnv(fake, test.config)
			readText := fake.deps.Files.ReadText
			payloadReads := 0
			fake.deps.Files.ReadText = func(path string) (string, error) {
				if path == startTestPayloadPath {
					payloadReads++
				}
				return readText(path)
			}

			code := Run(context.Background(), []string{"start", "--name", "seat", "--", "omp"}, fake.deps)
			assertDeepEqual(t, code, 1)
			assertContainsLine(t, fake.errors, `seat "seat"`)
			assertContainsLine(t, fake.errors, test.key)
			assertDeepEqual(t, payloadReads, 0)
			assertDeepEqual(t, fake.writes, []recordedWrite(nil))
		})
	}
}

func TestStartQAUpdatesOnlyLaunchEnvironment(t *testing.T) {
	fake := testStartFake(fakeOptions{})
	setStartRuntime(fake, startTestQAList)
	setStartPayload(fake, ` { "env" : {"EXISTING":"keep"}, "unrelated" : {"value":17} } `)
	setStartEnv(fake, map[string]string{
		qaEndpointEnv:  "https://service.example",
		qaTokenPathEnv: "/run/credentials/token",
	})

	code := Run(context.Background(), []string{"start", "--name", "seat", "--", "omp"}, fake.deps)
	assertDeepEqual(t, code, 0)
	if len(fake.writes) != 2 {
		t.Fatalf("writes = %#v, want launch payload and seat config", fake.writes)
	}
	write := fake.writes[0]
	assertDeepEqual(t, write.path, startTestPayloadPath)
	var payload struct {
		Env       map[string]string `json:"env"`
		Unrelated struct {
			Value int `json:"value"`
		} `json:"unrelated"`
	}
	if err := json.Unmarshal(write.data, &payload); err != nil {
		t.Fatalf("decode updated payload: %v", err)
	}
	assertDeepEqual(t, payload.Env, map[string]string{
		"EXISTING":         "keep",
		"RIGEL_SERVER":     "https://service.example",
		"RIGEL_TOKEN_FILE": "/run/credentials/token",
	})
	assertDeepEqual(t, payload.Unrelated.Value, 17)
	assertDeepEqual(t, fake.writes[1].path, testSeatConf)
}

func TestStartQAFailsClosedOnPayloadFailures(t *testing.T) {
	tests := []struct {
		name     string
		payload  string
		readErr  error
		openErr  error
		writeErr error
	}{
		{name: "payload read failure", payload: startTestPayload, readErr: fs.ErrNotExist},
		{name: "malformed payload", payload: "{"},
		{name: "missing env object", payload: `{"unrelated":true}`},
		{name: "invalid env object", payload: `{"env":[]}`},
		{name: "open directory failure", payload: startTestPayload, openErr: errors.New("directory refused")},
		{name: "payload write failure", payload: startTestPayload, writeErr: errors.New("no space left")},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fake := testStartFake(fakeOptions{writeErr: test.writeErr})
			setStartRuntime(fake, startTestQAList)
			setStartPayload(fake, test.payload)
			setStartEnv(fake, map[string]string{
				qaEndpointEnv:  "https://service.example",
				qaTokenPathEnv: "/run/credentials/token",
			})
			if test.readErr != nil {
				readText := fake.deps.Files.ReadText
				fake.deps.Files.ReadText = func(path string) (string, error) {
					if path == startTestPayloadPath {
						return "", test.readErr
					}
					return readText(path)
				}
			}
			if test.openErr != nil {
				openSeatDir := fake.deps.Files.OpenSeatDir
				fake.deps.Files.OpenSeatDir = func(path string) (SeatDir, error) {
					if path == "/srv/agent" {
						return nil, test.openErr
					}
					return openSeatDir(path)
				}
			}

			code := Run(context.Background(), []string{"start", "--name", "seat", "--", "omp"}, fake.deps)
			assertDeepEqual(t, code, 1)
			assertContainsLine(t, fake.errors, `seat "seat"`)
			assertContainsLine(t, fake.errors, startTestPayloadPath)
			assertDeepEqual(t, fake.calls, []recordedCall(nil))
		})
	}
}

func TestStartDevDoesNotTouchLaunchPayload(t *testing.T) {
	tests := []struct {
		name   string
		config map[string]string
	}{
		{name: "QA configuration absent"},
		{
			name: "QA configuration present",
			config: map[string]string{
				qaEndpointEnv:  "https://service.example",
				qaTokenPathEnv: "/run/credentials/token",
			},
		},
	}
	var baseline *fakeHolder
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fake := testStartFake(fakeOptions{})
			setStartRuntime(fake, startTestDevList)
			setStartEnv(fake, test.config)
			payloadBytes := []byte("  not parsed or rewritten  ")
			readText := fake.deps.Files.ReadText
			payloadReads := 0
			fake.deps.Files.ReadText = func(path string) (string, error) {
				if path == startTestPayloadPath {
					payloadReads++
					return string(payloadBytes), nil
				}
				return readText(path)
			}
			openSeatDir := fake.deps.Files.OpenSeatDir
			openedDirectories := []string{}
			fake.deps.Files.OpenSeatDir = func(path string) (SeatDir, error) {
				openedDirectories = append(openedDirectories, path)
				return openSeatDir(path)
			}

			code := Run(context.Background(), []string{"start", "--name", "seat", "--", "omp"}, fake.deps)
			assertDeepEqual(t, code, 0)
			assertDeepEqual(t, payloadReads, 0)
			if strings.Contains(strings.Join(openedDirectories, " "), "/srv/agent") {
				t.Fatalf("opened directories = %q, must not touch payload directory", openedDirectories)
			}
			for _, write := range fake.writes {
				if write.path == startTestPayloadPath {
					t.Fatalf("Dev wrote launch payload bytes %q", write.data)
				}
			}
			assertDeepEqual(t, string(payloadBytes), "  not parsed or rewritten  ")
			if baseline == nil {
				baseline = fake
				return
			}
			assertDeepEqual(t, fake.errors, baseline.errors)
			assertDeepEqual(t, fake.output, baseline.output)
			assertDeepEqual(t, fake.calls, baseline.calls)
			assertDeepEqual(t, fake.writes, baseline.writes)
		})
	}
}
