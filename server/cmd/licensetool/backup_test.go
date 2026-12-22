package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBundleRoundTrip(t *testing.T) {
	body := bundleBody{Version: 1, CreatedAt: 5, Key: "KEYTEXT", History: []issued{{Serial: "a", Customer: "علی", Issued: 2}, {Serial: "b", Issued: 1}}}
	sealed, err := sealBundle("a-long-password", body)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(sealed), "KEYTEXT") {
		t.Fatal("the key is visible in the encrypted file")
	}
	got, err := openBundle("a-long-password", sealed)
	if err != nil || got.Key != "KEYTEXT" || len(got.History) != 2 || got.History[0].Customer != "علی" {
		t.Fatalf("round trip failed: %v %+v", err, got)
	}
	if _, err := openBundle("a-wrong-password", sealed); err == nil {
		t.Fatal("a wrong password was accepted")
	}
	sealed[len(sealed)-1] ^= 1
	if _, err := openBundle("a-long-password", sealed); err == nil {
		t.Fatal("a damaged file was accepted")
	}
	if _, err := sealBundle("short", body); err == nil {
		t.Fatal("a short password was accepted")
	}
}

func TestMergeHistory(t *testing.T) {
	cur := []issued{{Serial: "b", Issued: 20}}
	extra := []issued{{Serial: "a", Issued: 10}, {Serial: "b", Issued: 20}, {Serial: "c", Issued: 30}}
	out, added := mergeHistory(cur, extra)
	if added != 2 || len(out) != 3 || out[0].Serial != "c" || out[2].Serial != "a" {
		t.Fatalf("merge wrong: %d %+v", added, out)
	}
}

func TestCopyIntoKeepsNewest(t *testing.T) {
	dir := t.TempDir()
	d := filepath.Join(dir, "license-backups")
	_ = os.MkdirAll(d, 0o700)
	for i := 0; i < keepCopies+5; i++ {
		_ = os.WriteFile(filepath.Join(d, "issued-2000010"+string(rune('a'+i%26))+string(rune('a'+i/26))+".json"), []byte("[]"), 0o600)
	}
	if _, err := copyInto(dir, []byte("[]")); err != nil {
		t.Fatal(err)
	}
	ents, _ := os.ReadDir(d)
	if len(ents) != keepCopies {
		t.Fatalf("kept %d copies, want %d", len(ents), keepCopies)
	}
}
