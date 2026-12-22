package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, p, s string) {
	t.Helper()
	_ = os.MkdirAll(filepath.Dir(p), 0o755)
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestBackupKeepsSecretsOutOfThePlainCopy(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	t.Setenv("HB_PASSWORD", "a-good-password-1")
	src, dst := t.TempDir(), t.TempDir()
	write(t, filepath.Join(src, "app", "main.go"), "package main")
	write(t, filepath.Join(src, "app", ".env"), "DB_PASSWORD=TOPSECRETVALUE")
	write(t, filepath.Join(src, "lic", "hoormand-license-private.key"), "PRIVATEKEYTEXT")
	write(t, filepath.Join(src, "app", "backups", "dump.sql"), "CUSTOMERDATA")
	write(t, filepath.Join(src, "web", "node_modules", "x", "index.js"), "junk")
	write(t, filepath.Join(src, ".git", "HEAD"), "ref")
	if _, err := runOnce(src, dst, 150<<20); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dst, "files", "app", "main.go")); err != nil {
		t.Fatal("ordinary file not copied")
	}
	for _, no := range []string{"app/.env", "lic/hoormand-license-private.key", "app/backups/dump.sql", "web/node_modules/x/index.js", ".git/HEAD"} {
		if _, err := os.Stat(filepath.Join(dst, "files", filepath.FromSlash(no))); err == nil {
			t.Fatalf("%s must not be copied as it is", no)
		}
	}
	// nothing readable anywhere in the backup folder
	_ = filepath.WalkDir(dst, func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && !strings.HasSuffix(p, "main.go") {
			b, _ := os.ReadFile(p)
			for _, secret := range []string{"TOPSECRETVALUE", "PRIVATEKEYTEXT", "CUSTOMERDATA"} {
				if bytes.Contains(b, []byte(secret)) {
					t.Fatalf("%s is readable in %s", secret, p)
				}
			}
		}
		return nil
	})
	out := t.TempDir()
	if err := restore(filepath.Join(dst, "secrets", "secrets-latest.hpb"), out); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(out, "app", ".env")); string(b) != "DB_PASSWORD=TOPSECRETVALUE" {
		t.Fatalf("restored .env wrong: %q", b)
	}
	if b, _ := os.ReadFile(filepath.Join(out, "app", "backups", "dump.sql")); string(b) != "CUSTOMERDATA" {
		t.Fatal("restored dump wrong")
	}
	t.Setenv("HB_PASSWORD", "wrong-password-xx")
	if err := restore(filepath.Join(dst, "secrets", "secrets-latest.hpb"), t.TempDir()); err == nil {
		t.Fatal("wrong password accepted")
	}
}

func TestNoPasswordMeansSecretsAreSkippedNotCopied(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	t.Setenv("HB_PASSWORD", "")
	src, dst := t.TempDir(), t.TempDir()
	write(t, filepath.Join(src, "a.txt"), "hello")
	write(t, filepath.Join(src, ".env"), "SECRET=1")
	if _, err := runOnce(src, dst, 150<<20); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dst, "files", ".env")); err == nil {
		t.Fatal("a secret was copied in the clear")
	}
	if _, err := os.Stat(filepath.Join(dst, "secrets", "secrets-latest.hpb")); err == nil {
		t.Fatal("an archive was made without a password")
	}
}

func TestOnlyChangedFilesAreCopiedAndDeletesAreKept(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	t.Setenv("HB_PASSWORD", "a-good-password-1")
	src, dst := t.TempDir(), t.TempDir()
	write(t, filepath.Join(src, "a.txt"), "one")
	write(t, filepath.Join(src, "b.txt"), "two")
	es, _ := scan(src, 0)
	r, _ := backup(src, dst, es)
	if r.copied != 2 {
		t.Fatalf("first pass copied %d", r.copied)
	}
	es, _ = scan(src, 0)
	r, _ = backup(src, dst, es)
	if r.copied != 0 || r.same != 2 {
		t.Fatalf("second pass should copy nothing: %+v", r)
	}
	write(t, filepath.Join(src, "a.txt"), "ONE CHANGED")
	_ = os.Remove(filepath.Join(src, "b.txt"))
	es, _ = scan(src, 0)
	r, _ = backup(src, dst, es)
	if r.copied != 1 {
		t.Fatalf("changed file not copied: %+v", r)
	}
	if b, _ := os.ReadFile(filepath.Join(dst, "files", "b.txt")); string(b) != "two" {
		t.Fatal("a deleted source file must stay in the backup")
	}
	if b, _ := os.ReadFile(filepath.Join(dst, "files", "a.txt")); string(b) != "ONE CHANGED" {
		t.Fatal("updated content missing")
	}
}
