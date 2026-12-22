// projectbackup keeps a safe copy of a project folder inside the OneDrive folder, by itself, for as long as the computer is on.
//
//	projectbackup watch   -src D:\Project -dst C:\Users\<you>\OneDrive\Project-Backup   run for ever (started at sign-in), copy after every change
//	projectbackup once    -src ... -dst ...                                             one pass, then stop
//	projectbackup restore <file.hpb> <folder>                                          open an encrypted secrets file (asks for the password)
//
// Two kinds of files:
//   - ordinary files are copied as they are into <dst>\files (it only adds and updates; nothing is ever deleted from the backup);
//   - secrets (.env files, keys, certificates, licence history, databases dumps and customer data folders) are NEVER copied as they are:
//     they are packed into ONE archive and encrypted with the owner's password (AES-256-GCM) into <dst>\secrets, so a stolen
//     OneDrive account shows nothing readable.
// The password is read from %LOCALAPPDATA%\HoormandBackup\password.txt (or the HB_PASSWORD variable); without it the secrets are skipped
// (never copied in the clear) and the log says so.
package main

import (
	"archive/tar"
	"bufio"
	"bytes"
	"compress/gzip"
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	magic       = "HPB1"
	rounds      = 600000
	keepSecrets = 10
	maxSecrets  = 400 << 20 // the secrets archive is built in memory; refuse to go past this
)

var (
	// not copied at all: they can be rebuilt (dependencies, build output, caches) or are in GitHub (.git)
	skipDirs = set("node_modules", "dist", ".git", "__pycache__", ".cache", "vendor", ".vite", ".next", ".gradle", "target")
	// copied only inside the encrypted archive
	secretDirs  = set("backups", "backups-demo", "files", "files-demo", "recordings", "recordings-demo", "license-backups")
	secretNames = []string{".env", "*.env", "*.key", "*.pem", "*.pfx", "*.p12", "issued-licenses.json", "portal-settings.json", "id_rsa*", "id_ed25519*", "*.kdbx"}
	skipFiles   = []string{"*.tmp", "~$*", "thumbs.db", "desktop.ini"}
)

func set(v ...string) map[string]bool {
	m := map[string]bool{}
	for _, x := range v {
		m[x] = true
	}
	return m
}

func matchAny(name string, pats []string) bool {
	n := strings.ToLower(name)
	for _, p := range pats {
		if ok, _ := filepath.Match(p, n); ok {
			return true
		}
	}
	return false
}

type entry struct {
	rel     string
	abs     string
	size    int64
	mod     int64
	secret  bool
	tooBig  bool
	sigText string
}

func logDir() string {
	d := os.Getenv("LOCALAPPDATA")
	if d == "" {
		d, _ = os.UserHomeDir()
	}
	return filepath.Join(d, "HoormandBackup")
}

func logf(format string, a ...any) {
	line := time.Now().Format("2006-01-02 15:04:05") + "  " + fmt.Sprintf(format, a...) + "\n"
	fmt.Print(line)
	_ = os.MkdirAll(logDir(), 0o700)
	p := filepath.Join(logDir(), "log.txt")
	if st, err := os.Stat(p); err == nil && st.Size() > 1<<20 {
		_ = os.Rename(p, p+".old")
	}
	if f, err := os.OpenFile(p, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
		_, _ = f.WriteString(line)
		_ = f.Close()
	}
}

func password() string {
	if p := os.Getenv("HB_PASSWORD"); p != "" {
		return p
	}
	b, err := os.ReadFile(filepath.Join(logDir(), "password.txt"))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

// scan lists every file under src with what to do with it.
func scan(src string, maxFile int64) ([]entry, error) {
	var out []entry
	err := filepath.WalkDir(src, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return nil // a file in use or without rights: skip it, do not stop
		}
		rel, _ := filepath.Rel(src, p)
		if d.IsDir() {
			if rel != "." && skipDirs[strings.ToLower(d.Name())] {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() || matchAny(d.Name(), skipFiles) {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		e := entry{rel: rel, abs: p, size: info.Size(), mod: info.ModTime().UnixNano()}
		for _, part := range strings.Split(filepath.ToSlash(rel), "/") {
			if secretDirs[strings.ToLower(part)] {
				e.secret = true
			}
		}
		if matchAny(d.Name(), secretNames) {
			e.secret = true
		}
		if !e.secret && maxFile > 0 && e.size > maxFile {
			e.tooBig = true
		}
		e.sigText = fmt.Sprintf("%s|%d|%d", filepath.ToSlash(rel), e.size, e.mod)
		out = append(out, e)
		return nil
	})
	sort.Slice(out, func(i, j int) bool { return out[i].rel < out[j].rel })
	return out, err
}

func hashOf(es []entry, secret bool) string {
	h := sha256.New()
	for _, e := range es {
		if e.secret == secret {
			h.Write([]byte(e.sigText + "\n"))
		}
	}
	return hex.EncodeToString(h.Sum(nil))
}

func copyFile(srcP, dstP string, mod int64) error {
	if err := os.MkdirAll(filepath.Dir(dstP), 0o755); err != nil {
		return err
	}
	in, err := os.Open(srcP)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dstP + ".hbtmp"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	_ = os.Chtimes(tmp, time.Now(), time.Unix(0, mod))
	_ = os.Remove(dstP)
	return os.Rename(tmp, dstP)
}

func seal(pass string, plain []byte) ([]byte, error) {
	salt, nonce := make([]byte, 16), make([]byte, 12)
	_, _ = rand.Read(salt)
	_, _ = rand.Read(nonce)
	k, err := pbkdf2.Key(sha256.New, pass, salt, rounds, 32)
	if err != nil {
		return nil, err
	}
	blk, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	out := append([]byte(magic), salt...)
	out = append(out, nonce...)
	return g.Seal(out, nonce, plain, []byte(magic)), nil
}

func openSealed(pass string, data []byte) ([]byte, error) {
	head := len(magic) + 28
	if len(data) < head+16 || string(data[:len(magic)]) != magic {
		return nil, errors.New("این فایل پشتیبان رمزدار هورمند نیست یا خراب است")
	}
	salt, nonce := data[len(magic):len(magic)+16], data[len(magic)+16:head]
	k, err := pbkdf2.Key(sha256.New, pass, salt, rounds, 32)
	if err != nil {
		return nil, err
	}
	blk, _ := aes.NewCipher(k)
	g, _ := cipher.NewGCM(blk)
	plain, err := g.Open(nil, nonce, data[head:], []byte(magic))
	if err != nil {
		return nil, errors.New("رمز اشتباه است یا فایل خراب شده است")
	}
	return plain, nil
}

func packSecrets(es []entry) ([]byte, int, error) {
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	n := 0
	for _, e := range es {
		if !e.secret {
			continue
		}
		b, err := os.ReadFile(e.abs)
		if err != nil {
			continue
		}
		if buf.Len()+len(b) > maxSecrets {
			logf("هشدار: حجم فایل‌های حساس از حد گذشت؛ %s در آرشیو رمزدار نیامد", e.rel)
			continue
		}
		if err := tw.WriteHeader(&tar.Header{Name: filepath.ToSlash(e.rel), Mode: 0o600, Size: int64(len(b)), ModTime: time.Unix(0, e.mod)}); err != nil {
			return nil, 0, err
		}
		if _, err := tw.Write(b); err != nil {
			return nil, 0, err
		}
		n++
	}
	if err := tw.Close(); err != nil {
		return nil, 0, err
	}
	if err := gz.Close(); err != nil {
		return nil, 0, err
	}
	return buf.Bytes(), n, nil
}

type result struct {
	copied, same, skippedBig, secrets int
	secretsDone                       bool
}

// backup does one full pass: plain files are copied if new or changed; the secrets are re-packed only if they changed.
func backup(src, dst string, es []entry) (result, error) {
	var r result
	for _, e := range es {
		if e.secret {
			continue
		}
		if e.tooBig {
			r.skippedBig++
			continue
		}
		target := filepath.Join(dst, "files", e.rel)
		if st, err := os.Stat(target); err == nil && st.Size() == e.size && st.ModTime().UnixNano()/1e6 == e.mod/1e6 {
			r.same++
			continue
		}
		if err := copyFile(e.abs, target, e.mod); err != nil {
			logf("نسخه نشد: %s (%v)", e.rel, err)
			continue
		}
		r.copied++
	}
	// secrets
	sdir := filepath.Join(dst, "secrets")
	sigFile := filepath.Join(sdir, "last.sig")
	sig := hashOf(es, true)
	old, _ := os.ReadFile(sigFile)
	anySecret := false
	for _, e := range es {
		if e.secret {
			anySecret = true
			break
		}
	}
	if anySecret && string(old) != sig {
		pass := password()
		if pass == "" {
			logf("هشدار: رمز پشتیبان تنظیم نشده؛ فایل‌های حساس (رمزها، کلیدها، دادهٔ مشتری) کپی نشدند. Setup-Backup.cmd را اجرا کنید")
		} else {
			plain, n, err := packSecrets(es)
			if err != nil {
				return r, err
			}
			sealed, err := seal(pass, plain)
			if err != nil {
				return r, err
			}
			_ = os.MkdirAll(sdir, 0o700)
			name := "secrets-" + time.Now().Format("20060102-150405") + ".hpb"
			if err := os.WriteFile(filepath.Join(sdir, name), sealed, 0o600); err != nil {
				return r, err
			}
			_ = os.WriteFile(filepath.Join(sdir, "secrets-latest.hpb"), sealed, 0o600)
			_ = os.WriteFile(sigFile, []byte(sig), 0o600)
			r.secrets, r.secretsDone = n, true
			ents, _ := os.ReadDir(sdir)
			var names []string
			for _, x := range ents {
				if strings.HasPrefix(x.Name(), "secrets-2") && strings.HasSuffix(x.Name(), ".hpb") {
					names = append(names, x.Name())
				}
			}
			sort.Strings(names)
			for len(names) > keepSecrets {
				_ = os.Remove(filepath.Join(sdir, names[0]))
				names = names[1:]
			}
		}
	}
	status := fmt.Sprintf("آخرین پشتیبان: %s\nمنبع: %s\nفایل کپی‌شده این بار: %d (بدون تغییر: %d)\nفایل حساس در آرشیو رمزدار: %d\nفایل بزرگ ردشده: %d\n",
		time.Now().Format("2006-01-02 15:04:05"), src, r.copied, r.same, r.secrets, r.skippedBig)
	_ = os.WriteFile(filepath.Join(dst, "BACKUP-STATUS.txt"), []byte(status), 0o644)
	return r, nil
}

func runOnce(src, dst string, maxFile int64) (string, error) {
	es, err := scan(src, maxFile)
	if err != nil {
		return "", err
	}
	r, err := backup(src, dst, es)
	if err != nil {
		return "", err
	}
	logf("پشتیبان انجام شد: %d فایل کپی شد، %d بدون تغییر، %d فایل حساس رمزدار شد%s", r.copied, r.same, r.secrets, map[bool]string{true: "", false: " (حساس‌ها بدون تغییر)"}[r.secretsDone])
	return hashOf(es, false) + hashOf(es, true), nil
}

func watch(src, dst string, every time.Duration, maxFile int64) {
	logf("شروع شد: %s ← %s (هر %v بررسی می‌شود)", src, dst, every)
	done, prev := "", ""
	for {
		es, err := scan(src, maxFile)
		if err != nil {
			logf("خواندن پوشه ممکن نشد: %v", err)
		} else {
			cur := hashOf(es, false) + hashOf(es, true)
			switch {
			case cur == done:
			case cur != prev:
				prev = cur // still changing: wait one more round so half-saved files are not copied
			default:
				if h, err := runOnce(src, dst, maxFile); err != nil {
					logf("خطا در پشتیبان: %v (دوباره تلاش می‌شود)", err)
				} else {
					done = h
				}
			}
		}
		time.Sleep(every)
	}
}

func restore(file, out string) error {
	data, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	pass := os.Getenv("HB_PASSWORD")
	if pass == "" {
		fmt.Print("رمز پشتیبان: ")
		line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		pass = strings.TrimSpace(line)
	}
	plain, err := openSealed(pass, data)
	if err != nil {
		return err
	}
	gz, err := gzip.NewReader(bytes.NewReader(plain))
	if err != nil {
		return err
	}
	tr := tar.NewReader(gz)
	n := 0
	root, _ := filepath.Abs(out)
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		target := filepath.Join(root, filepath.FromSlash(h.Name))
		if !strings.HasPrefix(target, root+string(os.PathSeparator)) {
			return errors.New("مسیر نامعتبر در فایل: " + h.Name)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		b, err := io.ReadAll(tr)
		if err != nil {
			return err
		}
		if err := os.WriteFile(target, b, 0o600); err != nil {
			return err
		}
		n++
	}
	fmt.Printf("%d فایل در %s باز شد.\n", n, root)
	return nil
}

func main() {
	if len(os.Args) < 2 {
		fmt.Println("usage: projectbackup watch|once -src <folder> -dst <folder> | restore <file.hpb> <folder>")
		os.Exit(2)
	}
	switch os.Args[1] {
	case "restore":
		if len(os.Args) < 4 {
			fmt.Println("usage: projectbackup restore <file.hpb> <folder>")
			os.Exit(2)
		}
		if err := restore(os.Args[2], os.Args[3]); err != nil {
			fmt.Println("خطا:", err)
			os.Exit(1)
		}
	case "watch", "once":
		fs := flag.NewFlagSet("x", flag.ExitOnError)
		src := fs.String("src", `D:\Project`, "folder to protect")
		dst := fs.String("dst", "", "backup folder (inside OneDrive)")
		every := fs.Duration("every", 60*time.Second, "how often to look for changes")
		maxMB := fs.Int64("maxmb", 150, "ordinary files bigger than this are skipped (MB)")
		_ = fs.Parse(os.Args[2:])
		if *dst == "" {
			fmt.Println("-dst is required")
			os.Exit(2)
		}
		if a, b := filepath.Clean(*src), filepath.Clean(*dst); strings.HasPrefix(strings.ToLower(b), strings.ToLower(a)+string(os.PathSeparator)) {
			fmt.Println("the backup folder must not be inside the source folder")
			os.Exit(2)
		}
		if os.Args[1] == "once" {
			if _, err := runOnce(*src, *dst, *maxMB<<20); err != nil {
				logf("خطا: %v", err)
				os.Exit(1)
			}
			return
		}
		watch(*src, *dst, *every, *maxMB<<20)
	default:
		fmt.Println("unknown command")
		os.Exit(2)
	}
}
