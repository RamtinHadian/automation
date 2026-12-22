package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Backup of the sold licences. Two things matter and both live only on the vendor's own computer:
//   1. the history of every issued code (issued-licenses.json): without it the codes sold so far cannot be looked up or re-sent;
//   2. the private key: without it no new code (renewal) can be made.
// (Codes already given to customers keep working even if both are lost, because the servers hold only the public key.)
//
// What the portal does:
//   - after every issued code it writes a dated copy of the history into <key folder>/license-backups (the newest 60 are kept) and,
//     when a second folder is chosen (another disk, a flash drive, a cloud-synced folder), into that folder too;
//   - on request it makes ONE encrypted file (.hlbk) holding the private key and the whole history, protected by a password.
//     That file is safe to keep on a flash drive or in cloud storage; without the password it is unreadable.

const (
	bundleMagic  = "HLBK1"
	pbkdfRounds  = 600000
	keepCopies   = 60
	minBackupPwd = 10
)

type portalSettings struct {
	MirrorDir  string `json:"mirrorDir"`
	LastBundle int64  `json:"lastBundle"`
	LastCount  int    `json:"lastCount"`
}

type bundleBody struct {
	Version   int      `json:"version"`
	CreatedAt int64    `json:"createdAt"`
	Key       string   `json:"key"` // the private key file as it is (base64 text)
	History   []issued `json:"history"`
}

func deriveBundleKey(password string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, password, salt, pbkdfRounds, 32)
}

// sealBundle encrypts the key and the history with a password (AES-256-GCM, key from PBKDF2-SHA256).
func sealBundle(password string, body bundleBody) ([]byte, error) {
	if len([]rune(password)) < minBackupPwd {
		return nil, errors.New("رمز پشتیبان باید دست‌کم ۱۰ نویسه باشد.")
	}
	plain, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	salt, nonce := make([]byte, 16), make([]byte, 12)
	_, _ = rand.Read(salt)
	_, _ = rand.Read(nonce)
	k, err := deriveBundleKey(password, salt)
	if err != nil {
		return nil, err
	}
	blk, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	out := append([]byte(bundleMagic), salt...)
	out = append(out, nonce...)
	return gcm.Seal(out, nonce, plain, []byte(bundleMagic)), nil
}

// openBundle is the reverse; a wrong password or a damaged file gives one plain error.
func openBundle(password string, data []byte) (bundleBody, error) {
	var body bundleBody
	head := len(bundleMagic) + 16 + 12
	if len(data) < head+16 || string(data[:len(bundleMagic)]) != bundleMagic {
		return body, errors.New("این فایل پشتیبان هورمند نیست یا خراب شده است.")
	}
	salt := data[len(bundleMagic) : len(bundleMagic)+16]
	nonce := data[len(bundleMagic)+16 : head]
	k, err := deriveBundleKey(password, salt)
	if err != nil {
		return body, err
	}
	blk, err := aes.NewCipher(k)
	if err != nil {
		return body, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return body, err
	}
	plain, err := gcm.Open(nil, nonce, data[head:], []byte(bundleMagic))
	if err != nil {
		return body, errors.New("رمز اشتباه است یا فایل پشتیبان خراب شده است.")
	}
	if json.Unmarshal(plain, &body) != nil || body.Key == "" {
		return body, errors.New("محتوای پشتیبان نامعتبر است.")
	}
	return body, nil
}

// mergeHistory adds the records of `extra` that `base` does not have (matched by serial); newest first.
func mergeHistory(base, extra []issued) ([]issued, int) {
	have := map[string]bool{}
	for _, r := range base {
		have[r.Serial] = true
	}
	added := 0
	out := append([]issued{}, base...)
	for _, r := range extra {
		if r.Serial != "" && !have[r.Serial] {
			have[r.Serial] = true
			out = append(out, r)
			added++
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Issued > out[j].Issued })
	return out, added
}

// copyInto writes a dated copy of the history into dir/license-backups and keeps only the newest keepCopies.
func copyInto(dir string, data []byte) (string, error) {
	d := filepath.Join(dir, "license-backups")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return "", err
	}
	name := "issued-" + time.Now().Format("20060102-150405") + ".json"
	if err := os.WriteFile(filepath.Join(d, name), data, 0o600); err != nil {
		return "", err
	}
	ents, _ := os.ReadDir(d)
	var names []string
	for _, e := range ents {
		if !e.IsDir() && strings.HasPrefix(e.Name(), "issued-") && strings.HasSuffix(e.Name(), ".json") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for len(names) > keepCopies {
		_ = os.Remove(filepath.Join(d, names[0]))
		names = names[1:]
	}
	return filepath.Join(d, name), nil
}

type backupState struct {
	mu         sync.Mutex
	lastCopy   int64
	lastErr    string
	mirrorErr  string
	copiesHere int
}

// registerBackup adds the backup routes of the portal. load/save read and write the history under the portal's own lock.
func registerBackup(mux *http.ServeMux, guard func(http.HandlerFunc) http.HandlerFunc, reply func(http.ResponseWriter, int, any), keyPath, historyPath string, hmu *sync.Mutex, load func() []issued, save func([]issued) error) (autoCopy func()) {
	keyDir := filepath.Dir(keyPath)
	settingsPath := filepath.Join(keyDir, "portal-settings.json")
	st := &backupState{}
	readSettings := func() portalSettings {
		var s portalSettings
		if b, err := os.ReadFile(settingsPath); err == nil {
			_ = json.Unmarshal(b, &s)
		}
		return s
	}
	writeSettings := func(s portalSettings) error {
		b, _ := json.MarshalIndent(s, "", "  ")
		return os.WriteFile(settingsPath, b, 0o600)
	}
	// autoCopy is called right after the history was saved (the caller already holds the history lock).
	autoCopy = func() {
		data, err := os.ReadFile(historyPath)
		if err != nil || len(data) == 0 {
			return
		}
		st.mu.Lock()
		defer st.mu.Unlock()
		st.lastErr, st.mirrorErr = "", ""
		if _, err := copyInto(keyDir, data); err != nil {
			st.lastErr = err.Error()
		} else {
			st.lastCopy = time.Now().Unix()
		}
		if m := readSettings().MirrorDir; m != "" {
			if _, err := copyInto(m, data); err != nil {
				st.mirrorErr = err.Error()
			}
		}
	}
	countCopies := func(dir string) int {
		ents, _ := os.ReadDir(filepath.Join(dir, "license-backups"))
		n := 0
		for _, e := range ents {
			if strings.HasPrefix(e.Name(), "issued-") {
				n++
			}
		}
		return n
	}

	mux.HandleFunc("/api/backup/status", guard(func(w http.ResponseWriter, r *http.Request) {
		hmu.Lock()
		n := len(load())
		hmu.Unlock()
		s := readSettings()
		st.mu.Lock()
		defer st.mu.Unlock()
		reply(w, 200, map[string]any{
			"issued": n, "lastCopy": st.lastCopy, "copyError": st.lastErr, "mirrorError": st.mirrorErr,
			"copiesHere": countCopies(keyDir), "copiesMirror": func() int {
				if s.MirrorDir == "" {
					return 0
				}
				return countCopies(s.MirrorDir)
			}(),
			"folder": filepath.Join(keyDir, "license-backups"), "mirrorDir": s.MirrorDir,
			"lastBundle": s.LastBundle, "lastBundleCount": s.LastCount,
		})
	}))

	mux.HandleFunc("/api/backup/mirror", guard(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Dir string `json:"dir"`
		}
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<14)).Decode(&in)
		dir := strings.TrimSpace(strings.Trim(strings.TrimSpace(in.Dir), `"`))
		s := readSettings()
		if dir == "" {
			s.MirrorDir = ""
			_ = writeSettings(s)
			reply(w, 200, map[string]string{"ok": "1"})
			return
		}
		if !filepath.IsAbs(dir) {
			reply(w, 400, map[string]string{"error": "مسیر کامل پوشه را بنویسید (مثل D:\\license-backup)."})
			return
		}
		if same, _ := filepath.Rel(keyDir, dir); same == "." {
			reply(w, 400, map[string]string{"error": "پوشهٔ دوم باید جای دیگری باشد، نه کنار خود کلید."})
			return
		}
		hmu.Lock()
		data, _ := os.ReadFile(historyPath)
		hmu.Unlock()
		if len(data) == 0 {
			data = []byte("[]")
		}
		if _, err := copyInto(dir, data); err != nil {
			reply(w, 400, map[string]string{"error": "در این پوشه نمی‌شود نوشت: " + err.Error()})
			return
		}
		s.MirrorDir = dir
		if err := writeSettings(s); err != nil {
			reply(w, 500, map[string]string{"error": err.Error()})
			return
		}
		reply(w, 200, map[string]string{"ok": "1"})
	}))

	mux.HandleFunc("/api/backup/bundle", guard(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Password string `json:"password"`
		}
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<14)).Decode(&in)
		kraw, err := os.ReadFile(keyPath)
		if err != nil {
			reply(w, 500, map[string]string{"error": "فایل کلید خوانده نشد: " + err.Error()})
			return
		}
		hmu.Lock()
		hist := load()
		hmu.Unlock()
		sealed, err := sealBundle(in.Password, bundleBody{Version: 1, CreatedAt: time.Now().Unix(), Key: strings.TrimSpace(string(kraw)), History: hist})
		if err != nil {
			reply(w, 400, map[string]string{"error": err.Error()})
			return
		}
		name := "hoormand-license-backup-" + time.Now().Format("20060102-150405") + ".hlbk"
		saved := ""
		s := readSettings()
		if s.MirrorDir != "" {
			if err := os.MkdirAll(filepath.Join(s.MirrorDir, "license-backups"), 0o700); err == nil {
				if os.WriteFile(filepath.Join(s.MirrorDir, "license-backups", name), sealed, 0o600) == nil {
					saved = filepath.Join(s.MirrorDir, "license-backups", name)
				}
			}
		}
		s.LastBundle, s.LastCount = time.Now().Unix(), len(hist)
		_ = writeSettings(s)
		reply(w, 200, map[string]any{"name": name, "data": base64.StdEncoding.EncodeToString(sealed), "mirrorCopy": saved})
	}))

	mux.HandleFunc("/api/backup/restore", guard(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Data     string `json:"data"`
			Password string `json:"password"`
			Apply    bool   `json:"apply"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<20)).Decode(&in) != nil {
			reply(w, 400, map[string]string{"error": "درخواست نامعتبر است."})
			return
		}
		raw, err := base64.StdEncoding.DecodeString(in.Data)
		if err != nil {
			reply(w, 400, map[string]string{"error": "فایل خوانده نشد."})
			return
		}
		body, err := openBundle(in.Password, raw)
		if err != nil {
			reply(w, 400, map[string]string{"error": err.Error()})
			return
		}
		hmu.Lock()
		defer hmu.Unlock()
		cur := load()
		merged, added := mergeHistory(cur, body.History)
		curKey, _ := os.ReadFile(keyPath)
		sameKey := strings.TrimSpace(string(curKey)) == body.Key
		res := map[string]any{"inBackup": len(body.History), "missing": added, "sameKey": sameKey, "createdAt": body.CreatedAt, "applied": false}
		if in.Apply {
			if added > 0 {
				if err := save(merged); err != nil {
					reply(w, 500, map[string]string{"error": "ذخیرهٔ تاریخچه ممکن نشد: " + err.Error()})
					return
				}
			}
			if !sameKey {
				// never overwrite the key in use: the saved one goes next to it and the owner decides
				if err := os.WriteFile(keyPath+".restored", []byte(body.Key), 0o600); err != nil {
					reply(w, 500, map[string]string{"error": err.Error()})
					return
				}
				res["keyFile"] = keyPath + ".restored"
			}
			res["applied"] = true
		}
		reply(w, 200, res)
	}))
	return autoCopy
}
