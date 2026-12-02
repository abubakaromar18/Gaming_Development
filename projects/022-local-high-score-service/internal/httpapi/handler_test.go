package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/internal/service"
)

type memStore struct {
	data    map[string]leaderboard.Snapshot
	failErr error
}

func (m *memStore) Load() (map[string]leaderboard.Snapshot, error) {
	return map[string]leaderboard.Snapshot{}, nil
}

func (m *memStore) Save(d map[string]leaderboard.Snapshot) error {
	if m.failErr != nil {
		return m.failErr
	}
	m.data = d
	return nil
}

func newServer(t *testing.T) (*httptest.Server, *memStore) {
	t.Helper()
	store := &memStore{}
	now := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	clock := func() time.Time { now = now.Add(time.Second); return now }
	svc, err := service.New(service.Config{Rules: leaderboard.DefaultRules(), MaxBoards: 2}, store, clock)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(New(svc, slog.New(slog.NewTextHandler(io.Discard, nil))))
	t.Cleanup(srv.Close)
	return srv, store
}

func do(t *testing.T, method, url, contentType, body string) (int, map[string]any) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var out map[string]any
	if resp.Header.Get("Content-Type") == "application/json" {
		if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
			t.Fatal(err)
		}
	}
	return resp.StatusCode, out
}

func post(t *testing.T, srv *httptest.Server, board, body string) (int, map[string]any) {
	t.Helper()
	return do(t, http.MethodPost, srv.URL+"/v1/boards/"+board+"/scores", "application/json", body)
}

func errCode(body map[string]any) string {
	e, _ := body["error"].(map[string]any)
	code, _ := e["code"].(string)
	return code
}

func TestSubmitFlow(t *testing.T) {
	srv, _ := newServer(t)

	status, body := post(t, srv, "arcade", `{"player":"Ace","score":1200,"runMs":61000}`)
	if status != http.StatusCreated || body["outcome"] != "new_entry" {
		t.Fatalf("status=%d body=%v", status, body)
	}
	entry := body["entry"].(map[string]any)
	if entry["rank"].(float64) != 1 || entry["runMs"].(float64) != 61000 || entry["achievedAt"] != "2026-06-01T00:00:01Z" {
		t.Errorf("entry = %v", entry)
	}

	status, body = post(t, srv, "arcade", `{"player":"ace","score":900,"runMs":61000}`)
	if status != http.StatusOK || body["outcome"] != "not_improved" {
		t.Fatalf("status=%d body=%v", status, body)
	}

	status, body = post(t, srv, "arcade", `{"player":"ACE","score":2400,"runMs":61000}`)
	if status != http.StatusCreated || body["outcome"] != "improved" {
		t.Fatalf("status=%d body=%v", status, body)
	}
}

func TestListingAndPlayerLookup(t *testing.T) {
	srv, _ := newServer(t)
	for _, b := range []string{
		`{"player":"one","score":300,"runMs":60000}`,
		`{"player":"two","score":200,"runMs":60000}`,
		`{"player":"three","score":100,"runMs":60000}`,
	} {
		if status, body := post(t, srv, "arcade", b); status != http.StatusCreated {
			t.Fatalf("status=%d body=%v", status, body)
		}
	}

	status, body := do(t, http.MethodGet, srv.URL+"/v1/boards/arcade/scores?offset=1&limit=1", "", "")
	if status != http.StatusOK || body["total"].(float64) != 3 {
		t.Fatalf("status=%d body=%v", status, body)
	}
	entries := body["entries"].([]any)
	if len(entries) != 1 || entries[0].(map[string]any)["player"] != "two" {
		t.Fatalf("entries = %v", entries)
	}

	status, body = do(t, http.MethodGet, srv.URL+"/v1/boards/arcade/players/THREE", "", "")
	if status != http.StatusOK || body["rank"].(float64) != 3 {
		t.Fatalf("status=%d body=%v", status, body)
	}

	status, body = do(t, http.MethodGet, srv.URL+"/v1/boards", "", "")
	boards := body["boards"].([]any)
	if status != http.StatusOK || len(boards) != 1 || boards[0].(map[string]any)["entries"].(float64) != 3 {
		t.Fatalf("status=%d body=%v", status, body)
	}
}

func TestErrorResponses(t *testing.T) {
	srv, _ := newServer(t)
	post(t, srv, "arcade", `{"player":"ace","score":1,"runMs":60000}`)
	post(t, srv, "second", `{"player":"ace","score":1,"runMs":60000}`)

	cases := []struct {
		name, method, path, ctype, body string
		status                          int
		code                            string
	}{
		{"validation", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":"x","score":-1,"runMs":10}`, 422, "validation_failed"},
		{"missing fields", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":"ace"}`, 422, "validation_failed"},
		{"unknown field", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":"ace","score":1,"runMs":60000,"admin":true}`, 400, "bad_request"},
		{"malformed json", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":`, 400, "bad_request"},
		{"trailing data", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":"ace","score":1,"runMs":60000}{}`, 400, "bad_request"},
		{"wrong type", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":"ace","score":"lots","runMs":60000}`, 400, "bad_request"},
		{"too large", "POST", "/v1/boards/arcade/scores", "application/json", `{"player":"` + strings.Repeat("a", 5000) + `"}`, 413, "body_too_large"},
		{"content type", "POST", "/v1/boards/arcade/scores", "text/plain", `{}`, 415, "unsupported_media_type"},
		{"bad board", "POST", "/v1/boards/Arcade!/scores", "application/json", `{"player":"ace","score":1,"runMs":60000}`, 400, "invalid_board"},
		{"board limit", "POST", "/v1/boards/third/scores", "application/json", `{"player":"ace","score":1,"runMs":60000}`, 409, "board_limit"},
		{"unknown board", "GET", "/v1/boards/missing/scores", "", "", 404, "unknown_board"},
		{"unknown player", "GET", "/v1/boards/arcade/players/nobody", "", "", 404, "unknown_player"},
		{"bad limit", "GET", "/v1/boards/arcade/scores?limit=1000", "", "", 400, "bad_query"},
		{"bad offset", "GET", "/v1/boards/arcade/scores?offset=-1", "", "", 400, "bad_query"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			status, body := do(t, tc.method, srv.URL+tc.path, tc.ctype, tc.body)
			if status != tc.status || errCode(body) != tc.code {
				t.Fatalf("status=%d code=%q, want %d %q (body %v)", status, errCode(body), tc.status, tc.code, body)
			}
		})
	}
}

func TestValidationDetailsListEveryProblem(t *testing.T) {
	srv, _ := newServer(t)
	_, body := post(t, srv, "arcade", `{}`)
	details := body["error"].(map[string]any)["details"].([]any)
	if len(details) != 3 || details[0].(map[string]any)["field"] != "player" {
		t.Fatalf("details = %v", details)
	}
}

func TestMethodNotAllowed(t *testing.T) {
	srv, _ := newServer(t)
	status, _ := do(t, http.MethodDelete, srv.URL+"/v1/boards/arcade/scores", "", "")
	if status != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d", status)
	}
}

func TestStorageFailureIsA500WithoutDetails(t *testing.T) {
	srv, store := newServer(t)
	store.failErr = errors.New("open /secret/path: permission denied")
	status, body := post(t, srv, "arcade", `{"player":"ace","score":1,"runMs":60000}`)
	if status != http.StatusInternalServerError || errCode(body) != "internal" {
		t.Fatalf("status=%d body=%v", status, body)
	}
	if strings.Contains(body["error"].(map[string]any)["message"].(string), "secret") {
		t.Error("internal error details leaked to client")
	}
}

func TestHealth(t *testing.T) {
	srv, _ := newServer(t)
	status, body := do(t, http.MethodGet, srv.URL+"/healthz", "", "")
	if status != http.StatusOK || body["status"] != "ok" {
		t.Fatalf("status=%d body=%v", status, body)
	}
}

func TestMsToDurationClamps(t *testing.T) {
	if d := msToDuration(1 << 62); d <= 0 {
		t.Errorf("overflowed to %v", d)
	}
	if d := msToDuration(-(1 << 62)); d >= 0 {
		t.Errorf("overflowed to %v", d)
	}
}
