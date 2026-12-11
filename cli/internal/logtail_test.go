package internal

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestLogFileNameMissingWrapsNotExist(t *testing.T) {
	dir := t.TempDir()
	_, err := LogFileName(dir, "NoSuchPlugin", "20261210")
	if err == nil {
		t.Fatal("expected an error for a missing log file")
	}
	if !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing log error should wrap os.ErrNotExist, got %v", err)
	}
}

func TestLogFileNameExisting(t *testing.T) {
	dir := t.TempDir()
	want := filepath.Join(dir, "Plugin_Demo_20261210.log")
	if err := os.WriteFile(want, []byte("2026-12-10 00:00:00 - INFO - x - {}\n"), 0644); err != nil {
		t.Fatal(err)
	}
	got, err := LogFileName(dir, "Demo", "20261210")
	if err != nil {
		t.Fatalf("existing log file should be found: %v", err)
	}
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestListPluginLogsEmptyDir(t *testing.T) {
	dir := t.TempDir()
	names, err := ListPluginLogs(dir)
	if err != nil {
		t.Fatalf("empty log dir should not error: %v", err)
	}
	if len(names) != 0 {
		t.Fatalf("expected no logs, got %v", names)
	}
}
