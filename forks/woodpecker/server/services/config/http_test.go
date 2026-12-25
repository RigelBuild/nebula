// Copyright 2026 Woodpecker Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package config_test

import (
<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
=======
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	"go.woodpecker-ci.org/woodpecker/v3/server/forge"
	forge_mocks "go.woodpecker-ci.org/woodpecker/v3/server/forge/mocks"
=======
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
	"go.woodpecker-ci.org/woodpecker/v3/server/model"
	"go.woodpecker-ci.org/woodpecker/v3/server/services/config"
	"go.woodpecker-ci.org/woodpecker/v3/server/services/utils"
)

<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
type readOnlyNetrcForge struct {
	forge.Forge
	netrc *model.Netrc
	err   error
}

func (f *readOnlyNetrcForge) ReadOnlyNetrc(_ context.Context, _ *model.Repo) (*model.Netrc, error) {
	return f.netrc, f.err
}

func TestFetchReadOnlyNetrc(t *testing.T) {
	_, privateKey, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)

	for _, tt := range []struct {
		name          string
		mintErr       error
		supportsNetrc bool
		wantNetrc     *model.Netrc
	}{
		{
			name:          "sends the minted netrc",
			supportsNetrc: true,
			wantNetrc: &model.Netrc{
				Machine:   "github.com",
				Login:     "x-access-token",
				Password:  "read-only-token",
				ExpiresAt: time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC),
				Type:      model.ForgeTypeGithub,
			},
		},
		{
			name:          "does not fetch config when minting fails",
			supportsNetrc: true,
			mintErr:       errors.New("token mint failed"),
		},
		{
			name:          "does not fetch config when netrc is nil",
			supportsNetrc: true,
		},
		{
			name:          "does not fetch config when netrc is incomplete",
			supportsNetrc: true,
			wantNetrc:     &model.Netrc{Machine: "github.com", Login: "x-access-token"},
		},
		{
			name: "does not fetch config without netrc capability",
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var requests atomic.Int32
			var gotNetrc *model.Netrc
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests.Add(1)
				var body struct {
					Netrc *model.Netrc `json:"netrc"`
				}
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					http.Error(w, err.Error(), http.StatusBadRequest)
					return
				}
				gotNetrc = body.Netrc
				_, _ = w.Write([]byte(`{"configs":[]}`))
			}))
			t.Cleanup(server.Close)

			client, err := utils.NewHTTPClient(privateKey, "loopback", time.Second)
			require.NoError(t, err)
			var forgeClient forge.Forge
			if tt.supportsNetrc {
				forgeClient = &readOnlyNetrcForge{netrc: tt.wantNetrc, err: tt.mintErr}
			} else {
				forgeClient = forge_mocks.NewMockForge(t)
			}
			service := config.NewHTTP(server.URL, client, true)
			files, err := service.Fetch(t.Context(), forgeClient, nil, &model.Repo{}, &model.Pipeline{}, nil, false)
			if tt.mintErr != nil || !tt.supportsNetrc || tt.wantNetrc == nil || tt.wantNetrc.Machine == "" || tt.wantNetrc.Login == "" || tt.wantNetrc.Password == "" {
				if tt.mintErr != nil {
					require.ErrorContains(t, err, tt.mintErr.Error())
				} else {
					require.Error(t, err)
				}
				assert.Empty(t, files)
				assert.Zero(t, requests.Load())
				return
			}
			require.NoError(t, err)
			assert.Empty(t, files)
			assert.EqualValues(t, 1, requests.Load())
			assert.Equal(t, tt.wantNetrc, gotNetrc)
		})
	}
}
=======
func TestHTTPFetchSendsRestart(t *testing.T) {
	_, privEd25519Key, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)

	var got struct {
		Restart *bool `json:"restart"`
	}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.Restart = nil
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer ts.Close()

	client, err := utils.NewHTTPClient(privEd25519Key, "loopback")
	require.NoError(t, err)
	fetcher := config.NewHTTP(ts.URL, client, false)

	for _, restart := range []bool{false, true} {
		_, err := fetcher.Fetch(t.Context(), nil, &model.User{}, &model.Repo{FullName: "owner/repo"}, &model.Pipeline{Number: 1}, nil, restart)
		require.NoError(t, err)
		require.NotNil(t, got.Restart, "request body has no restart field")
		assert.Equal(t, restart, *got.Restart)
	}
}

// An extension is a foreign service, whatever it answers must not be able to crash the server.
func TestHTTPExtensionRejectsNullConfig(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprint(w, `{"configs": [null]}`)
	}))
	defer ts.Close()

	_, privateKey, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)
	client, err := utils.NewHTTPClient(privateKey, "loopback")
	require.NoError(t, err)

	files, err := config.NewHTTP(ts.URL, client, false).Fetch(t.Context(), nil, nil, &model.Repo{}, &model.Pipeline{}, nil, false)
	require.ErrorContains(t, err, "empty config")
	assert.Nil(t, files)
}
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
