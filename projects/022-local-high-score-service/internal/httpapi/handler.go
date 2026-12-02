// Package httpapi exposes the high score service as a small JSON REST API.
//
//	GET  /healthz
//	GET  /v1/boards
//	GET  /v1/boards/{board}/scores?offset=0&limit=10
//	POST /v1/boards/{board}/scores        {"player":"Ace","score":1200,"runMs":61000}
//	GET  /v1/boards/{board}/players/{player}
package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/internal/service"
)

const (
	// MaxBodyBytes bounds a submission body; a real one is under 100 bytes.
	MaxBodyBytes = 4 << 10
	// DefaultLimit and MaxLimit bound page sizes for score listings.
	DefaultLimit = 10
	MaxLimit     = 100
)

type handler struct {
	svc *service.Service
	log *slog.Logger
}

// New returns the API's routes wrapped in request logging.
func New(svc *service.Service, log *slog.Logger) http.Handler {
	h := &handler{svc: svc, log: log}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", h.health)
	mux.HandleFunc("GET /v1/boards", h.listBoards)
	mux.HandleFunc("GET /v1/boards/{board}/scores", h.topScores)
	mux.HandleFunc("POST /v1/boards/{board}/scores", h.submit)
	mux.HandleFunc("GET /v1/boards/{board}/players/{player}", h.player)
	return h.logRequests(mux)
}

// entryJSON is the wire form of a ranked entry.
type entryJSON struct {
	Rank       int       `json:"rank"`
	Player     string    `json:"player"`
	Score      int64     `json:"score"`
	RunMs      int64     `json:"runMs"`
	AchievedAt time.Time `json:"achievedAt"`
}

func toJSON(r leaderboard.Ranked) entryJSON {
	return entryJSON{
		Rank:       r.Rank,
		Player:     r.Player,
		Score:      r.Score,
		RunMs:      r.RunDuration.Milliseconds(),
		AchievedAt: r.AchievedAt,
	}
}

// submitRequest uses pointers so a missing field can be told apart from zero.
type submitRequest struct {
	Player *string `json:"player"`
	Score  *int64  `json:"score"`
	RunMs  *int64  `json:"runMs"`
}

type submitResponse struct {
	Outcome leaderboard.Outcome `json:"outcome"`
	// Entry is the player's standing after the submission; omitted when the
	// score missed the board's cutoff.
	Entry *entryJSON `json:"entry,omitempty"`
}

type errorBody struct {
	Code    string                   `json:"code"`
	Message string                   `json:"message"`
	Details []leaderboard.FieldError `json:"details,omitempty"`
}

func (h *handler) health(w http.ResponseWriter, _ *http.Request) {
	h.writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *handler) listBoards(w http.ResponseWriter, _ *http.Request) {
	h.writeJSON(w, http.StatusOK, map[string]any{"boards": h.svc.Boards()})
}

func (h *handler) topScores(w http.ResponseWriter, r *http.Request) {
	offset, err := queryInt(r, "offset", 0, 0, 1<<31-1)
	if err != nil {
		h.writeError(w, http.StatusBadRequest, "bad_query", err.Error(), nil)
		return
	}
	limit, err := queryInt(r, "limit", DefaultLimit, 1, MaxLimit)
	if err != nil {
		h.writeError(w, http.StatusBadRequest, "bad_query", err.Error(), nil)
		return
	}
	board := r.PathValue("board")
	page, err := h.svc.Top(board, offset, limit)
	if err != nil {
		h.writeServiceError(w, err)
		return
	}
	entries := make([]entryJSON, len(page.Entries))
	for i, e := range page.Entries {
		entries[i] = toJSON(e)
	}
	h.writeJSON(w, http.StatusOK, map[string]any{
		"board": board, "total": page.Total, "offset": offset, "limit": limit, "entries": entries,
	})
}

func (h *handler) player(w http.ResponseWriter, r *http.Request) {
	standing, err := h.svc.Standing(r.PathValue("board"), r.PathValue("player"))
	if err != nil {
		h.writeServiceError(w, err)
		return
	}
	h.writeJSON(w, http.StatusOK, toJSON(standing))
}

func (h *handler) submit(w http.ResponseWriter, r *http.Request) {
	if ct := r.Header.Get("Content-Type"); ct != "" {
		if mt, _, err := mime.ParseMediaType(ct); err != nil || mt != "application/json" {
			h.writeError(w, http.StatusUnsupportedMediaType, "unsupported_media_type", "body must be application/json", nil)
			return
		}
	}
	req, status, err := decodeSubmit(w, r)
	if err != nil {
		code := "bad_request"
		if status == http.StatusRequestEntityTooLarge {
			code = "body_too_large"
		}
		h.writeError(w, status, code, err.Error(), nil)
		return
	}
	var missing []leaderboard.FieldError
	for _, f := range []struct {
		name    string
		present bool
	}{{"player", req.Player != nil}, {"score", req.Score != nil}, {"runMs", req.RunMs != nil}} {
		if !f.present {
			missing = append(missing, leaderboard.FieldError{Field: f.name, Message: "is required"})
		}
	}
	if len(missing) > 0 {
		h.writeError(w, http.StatusUnprocessableEntity, "validation_failed", "submission is invalid", missing)
		return
	}

	sub := leaderboard.Submission{
		Player:      *req.Player,
		Score:       *req.Score,
		RunDuration: msToDuration(*req.RunMs),
	}
	res, err := h.svc.Submit(r.PathValue("board"), sub)
	if err != nil {
		h.writeServiceError(w, err)
		return
	}
	body := submitResponse{Outcome: res.Outcome}
	if res.Standing != nil {
		e := toJSON(*res.Standing)
		body.Entry = &e
	}
	// 201 when the board changed, 200 when the score was valid but did not
	// change anything (not a personal best, or below the cutoff).
	replyStatus := http.StatusOK
	if res.Outcome.Changed() {
		replyStatus = http.StatusCreated
	}
	h.writeJSON(w, replyStatus, body)
}

// decodeSubmit strictly parses the body: one JSON object, no unknown fields,
// no trailing data, and no more than MaxBodyBytes.
func decodeSubmit(w http.ResponseWriter, r *http.Request) (submitRequest, int, error) {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, MaxBodyBytes))
	dec.DisallowUnknownFields()
	var req submitRequest
	if err := dec.Decode(&req); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return req, http.StatusRequestEntityTooLarge, errors.New("body exceeds 4 KiB")
		}
		return req, http.StatusBadRequest, errors.New("body is not a valid submission: " + err.Error())
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return req, http.StatusBadRequest, errors.New("body must contain a single JSON object")
	}
	return req, 0, nil
}

// msToDuration converts milliseconds, clamping to time.Duration's range so a
// huge value cannot overflow and wrap around to a different duration.
func msToDuration(ms int64) time.Duration {
	const maxMs = int64(1<<63-1) / int64(time.Millisecond)
	switch {
	case ms > maxMs:
		ms = maxMs
	case ms < -maxMs:
		ms = -maxMs
	}
	return time.Duration(ms) * time.Millisecond
}

func queryInt(r *http.Request, name string, def, lo, hi int) (int, error) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return def, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < lo || n > hi {
		return 0, errors.New(name + " must be an integer from " + strconv.Itoa(lo) + " to " + strconv.Itoa(hi))
	}
	return n, nil
}

// writeServiceError maps domain errors to HTTP statuses in one place.
func (h *handler) writeServiceError(w http.ResponseWriter, err error) {
	var ve *leaderboard.ValidationError
	switch {
	case errors.As(err, &ve):
		h.writeError(w, http.StatusUnprocessableEntity, "validation_failed", "submission is invalid", ve.Problems)
	case errors.Is(err, service.ErrInvalidBoardName):
		h.writeError(w, http.StatusBadRequest, "invalid_board", "board names are 1-32 lowercase letters, digits or '-'", nil)
	case errors.Is(err, service.ErrUnknownBoard):
		h.writeError(w, http.StatusNotFound, "unknown_board", "no such board", nil)
	case errors.Is(err, service.ErrUnknownPlayer):
		h.writeError(w, http.StatusNotFound, "unknown_player", "player is not on this board", nil)
	case errors.Is(err, service.ErrBoardLimit):
		h.writeError(w, http.StatusConflict, "board_limit", "no more boards can be created", nil)
	default:
		// Internal details (file paths, OS errors) go to the log, not the client.
		h.log.Error("request failed", "err", err)
		h.writeError(w, http.StatusInternalServerError, "internal", "internal error", nil)
	}
}

func (h *handler) writeError(w http.ResponseWriter, status int, code, msg string, details []leaderboard.FieldError) {
	h.writeJSON(w, status, map[string]errorBody{"error": {Code: code, Message: msg, Details: details}})
}

func (h *handler) writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		h.log.Warn("write response", "err", err)
	}
}

// statusRecorder captures the status code for the access log.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (h *handler) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		h.log.Info("request", "method", r.Method, "path", r.URL.Path, "status", rec.status,
			"duration", time.Since(start).Round(time.Microsecond))
	})
}
