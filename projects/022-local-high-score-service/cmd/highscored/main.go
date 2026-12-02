// Command highscored runs the high score service on localhost.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/internal/httpapi"
	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/internal/service"
	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/internal/storage"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	if err := run(os.Args[1:], log); err != nil {
		log.Error("highscored stopped", "err", err)
		os.Exit(1)
	}
}

func run(args []string, log *slog.Logger) error {
	defaults := leaderboard.DefaultRules()
	fs := flag.NewFlagSet("highscored", flag.ContinueOnError)
	addr := fs.String("addr", "127.0.0.1:8080", "listen address (loopback only)")
	dataPath := fs.String("data", "data/scores.json", "path of the JSON data file")
	capacity := fs.Int("capacity", defaults.Capacity, "entries kept per board")
	maxBoards := fs.Int("max-boards", 16, "maximum number of boards")
	maxRate := fs.Float64("max-points-per-second", defaults.MaxPointsPerSecond, "plausibility limit (0 disables)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if err := requireLoopback(*addr); err != nil {
		return err
	}

	rules := defaults
	rules.Capacity = *capacity
	rules.MaxPointsPerSecond = *maxRate
	svc, err := service.New(service.Config{Rules: rules, MaxBoards: *maxBoards}, storage.NewFile(*dataPath), wallClock)
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr:              *addr,
		Handler:           httpapi.New(svc, log),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errc := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", *addr, "data", *dataPath)
		errc <- srv.ListenAndServe()
	}()

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	log.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}
	if err := <-errc; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// wallClock is the production clock. Millisecond precision is plenty for
// tie-breaking (the sequence number settles exact ties) and keeps the JSON tidy.
func wallClock() time.Time { return time.Now().UTC().Truncate(time.Millisecond) }

// requireLoopback refuses to listen anywhere but this machine. The service
// has no authentication, so exposing it to a network would let anyone post
// scores.
func requireLoopback(addr string) error {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("bad -addr %q: %w", addr, err)
	}
	if host == "localhost" {
		return nil
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		return nil
	}
	return fmt.Errorf("-addr %q is not a loopback address; use 127.0.0.1, ::1 or localhost", addr)
}
