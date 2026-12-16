package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// Incoming letters («نامه‌های وارده», in «نامه‌نگاری»): the register of official letters that reach the company from outside.
// Every letter has an entry number, the date it arrived, the sender, the subject and (optionally) a scan; the secretariat (administrators, the
// CEO and the people who carry the tick «دبیرخانهٔ نامه‌های وارده») registers it and refers it to colleagues. A colleague sees only the letters
// referred to him and marks them as done. Nothing is deleted.

func inRegistrar(me auth.User) bool {
	return !subOff(me, "letters.incoming") && (me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters") || jsonx.Bool(me.M, "canRegisterIncoming"))
}

func inScanPath(id string) string  { return filepath.Join(filesDir(), "in-"+id+".scan") }
func inThumbPath(id string) string { return filepath.Join(filesDir(), "in-"+id+".thumb") }

func inReferredTo(doc jsonx.M, uid string) bool {
	for _, r := range jsonx.Arr(doc, "referrals") {
		if rm, ok := r.(map[string]any); ok && jsonx.Str(rm, "toId") == uid {
			return true
		}
	}
	return false
}

// GET /api/inletters
func inList(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	q := `SELECT data FROM incoming_letters WHERE $1 = ANY(referred) ORDER BY created_at DESC LIMIT 500`
	if inRegistrar(me) {
		q = `SELECT data FROM incoming_letters WHERE $1 <> '' ORDER BY created_at DESC LIMIT 2000`
	}
	raws, err := store.RawList(r.Context(), q, me.ID())
	if err != nil {
		internalError(w)
		return
	}
	out := make([]jsonx.M, 0, len(raws))
	for _, raw := range raws {
		out = append(out, jsonx.Decode(raw))
	}
	cats := []string{}
	if rows, err := store.Pool.Query(r.Context(), `SELECT name FROM incoming_categories ORDER BY name`); err == nil {
		for rows.Next() {
			var n string
			if rows.Scan(&n) == nil {
				cats = append(cats, n)
			}
		}
		rows.Close()
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"letters": out, "registrar": inRegistrar(me), "categories": cats, "canDelete": me.IsAdmin()})
}

// POST /api/inletters
func inCreate(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !inRegistrar(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	subject := strings.TrimSpace(jsonx.Str(body, "subject"))
	sender := strings.TrimSpace(jsonx.Str(body, "senderName"))
	if subject == "" || sender == "" {
		httpx.Error(w, http.StatusBadRequest, "فرستندهٔ نامه و موضوع آن را بنویسید.")
		return
	}
	ctx := r.Context()
	number := strings.TrimSpace(clip(jsonx.Str(body, "number"), 60))
	if number == "" {
		var n int64
		_ = store.Pool.QueryRow(ctx, `SELECT nextval('incoming_letters_seq')`).Scan(&n)
		number = "و-" + strconv.FormatInt(n, 10)
	} else {
		var dup int
		_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM incoming_letters WHERE data->>'number' = $1`, number).Scan(&dup)
		if dup > 0 {
			httpx.Error(w, http.StatusConflict, "این شمارهٔ ورود قبلاً ثبت شده است.")
			return
		}
	}
	id := "in-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	doc := jsonx.M{"id": id, "number": number, "subject": clip(subject, 200), "senderName": clip(sender, 120),
		"senderLetterNo": clip(jsonx.Str(body, "senderLetterNo"), 60), "letterDate": clip(jsonx.Str(body, "letterDate"), 20),
		"receivedDate": clip(jsonx.Str(body, "receivedDate"), 20), "summary": clip(jsonx.Str(body, "summary"), 20000), "category": inCatName(jsonx.Str(body, "category")),
		"registeredById": me.ID(), "registeredByName": me.Name(), "createdAt": icNowStr(), "referrals": []any{}, "hasFile": false}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO incoming_letters (id, data) VALUES ($1, $2)`, id, doc); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "id": id, "number": number})
}

func inLoad(r *http.Request, id string) (jsonx.M, bool) {
	var d []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM incoming_letters WHERE id = $1`, id).Scan(&d) != nil {
		return nil, false
	}
	return jsonx.Decode(d), true
}

func inSave(r *http.Request, doc jsonx.M) error {
	refs := []string{}
	for _, x := range jsonx.Arr(doc, "referrals") {
		if rm, ok := x.(map[string]any); ok {
			refs = append(refs, jsonx.Str(rm, "toId"))
		}
	}
	_, err := store.Pool.Exec(r.Context(), `UPDATE incoming_letters SET data = $2, referred = $3 WHERE id = $1`, jsonx.Str(doc, "id"), doc, refs)
	return err
}

// PUT /api/inletters/{id}/file?name=…: the scan
func inPutFile(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	doc, ok := inLoad(r, id)
	if !inRegistrar(me) || !ok {
		httpx.Forbidden(w)
		return
	}
	if err := os.MkdirAll(filesDir(), 0o750); err != nil {
		httpx.Error(w, http.StatusServiceUnavailable, "پوشهٔ ذخیرهٔ فایل‌ها در سرور در دسترس نیست.")
		return
	}
	thumb := r.URL.Query().Get("kind") == "thumb"
	dst, limit := inScanPath(id), int64(40<<20)
	if thumb {
		dst, limit = inThumbPath(id), 2<<20
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	tmp := dst + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		internalError(w)
		return
	}
	n, err := io.Copy(f, r.Body)
	f.Close()
	if err != nil || n == 0 {
		os.Remove(tmp)
		httpx.Error(w, http.StatusBadRequest, "فایل کامل دریافت نشد (حداکثر ۴۰ مگابایت).")
		return
	}
	if os.Rename(tmp, dst) != nil {
		internalError(w)
		return
	}
	if thumb {
		doc["hasThumb"] = true
	} else {
		doc["hasFile"], doc["fileName"], doc["fileSize"] = true, clip(r.URL.Query().Get("name"), 120), n
		doc["fileType"], doc["originalSize"] = clip(r.URL.Query().Get("type"), 60), inAtoi(r.URL.Query().Get("orig"))
	}
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// GET /api/inletters/{id}/file
func inGetFile(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	doc, ok := inLoad(r, id)
	if !ok || !(inRegistrar(me) || inReferredTo(doc, me.ID())) {
		httpx.Forbidden(w)
		return
	}
	path, ctype := inScanPath(id), jsonx.Str(doc, "fileType")
	if r.URL.Query().Get("kind") == "thumb" {
		path, ctype = inThumbPath(id), "image/webp"
	}
	f, err := os.Open(path)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "فایل اسکن روی سرور نیست.")
		return
	}
	defer f.Close()
	st, _ := f.Stat()
	if ctype != "image/webp" && ctype != "image/jpeg" && ctype != "image/png" && ctype != "application/pdf" {
		ctype = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ctype)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	http.ServeContent(w, r, "", st.ModTime(), f)
}

// POST /api/inletters/{id}/refer {toIds, note}
func inRefer(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	doc, found := inLoad(r, r.PathValue("id"))
	if !ok {
		return
	}
	if !inRegistrar(me) || !found {
		httpx.Forbidden(w)
		return
	}
	note := clip(jsonx.Str(body, "note"), 1000)
	refs := jsonx.Arr(doc, "referrals")
	added := []string{}
	for _, uid := range jsonx.Strings(body, "toIds") {
		p, ok := icUser(r.Context(), uid)
		if !ok || !p.active || inReferredTo(doc, uid) {
			continue
		}
		refs = append(refs, map[string]any{"toId": uid, "toName": p.name, "note": note, "at": icNowStr(), "byName": me.Name(), "status": "PENDING"})
		added = append(added, uid)
	}
	if len(added) == 0 {
		httpx.Error(w, http.StatusBadRequest, "کسی برای ارجاع انتخاب نشده (یا نامه قبلاً به او ارجاع شده است).")
		return
	}
	doc["referrals"] = refs
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	notify.Notify(r.Context(), added, notify.Note{Kind: "letter", Label: "نامهٔ وارده", Title: jsonx.Str(doc, "subject"), Body: "ارجاع از طرف " + me.Name(), Ref: jsonx.M{"type": "inletter"}, Repeat: true}, me.ID())
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// POST /api/inletters/{id}/acted {note}: the person it was referred to says it is done
func inActed(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	doc, found := inLoad(r, r.PathValue("id"))
	if !ok {
		return
	}
	if !found || !inReferredTo(doc, me.ID()) {
		httpx.Forbidden(w)
		return
	}
	refs := jsonx.Arr(doc, "referrals")
	for _, x := range refs {
		if rm, ok := x.(map[string]any); ok && jsonx.Str(rm, "toId") == me.ID() {
			rm["status"], rm["doneAt"], rm["doneNote"] = "DONE", icNowStr(), clip(jsonx.Str(body, "note"), 1000)
		}
	}
	doc["referrals"] = refs
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

func registerIncomingLetters(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/inletters", auth.Require(inList))
	mux.HandleFunc("POST /api/inletters/categories", auth.Require(inCatAdd))
	mux.HandleFunc("DELETE /api/inletters/categories", auth.Require(inCatDel))
	mux.HandleFunc("POST /api/inletters/{id}/category", auth.Require(inSetCat))
	mux.HandleFunc("DELETE /api/inletters/{id}", auth.Require(inDelete))
	mux.HandleFunc("POST /api/inletters", auth.Require(inCreate))
	mux.HandleFunc("PUT /api/inletters/{id}/file", auth.Require(inPutFile))
	mux.HandleFunc("GET /api/inletters/{id}/file", auth.Require(inGetFile))
	mux.HandleFunc("POST /api/inletters/{id}/refer", auth.Require(inRefer))
	mux.HandleFunc("POST /api/inletters/{id}/acted", auth.Require(inActed))
}

func inCatName(s string) string { return clip(strings.Join(strings.Fields(s), " "), 60) }

// POST /api/inletters/categories {name}: a new category (the secretariat)
func inCatAdd(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	name := inCatName(jsonx.Str(body, "name"))
	if !inRegistrar(me) || name == "" {
		httpx.Forbidden(w)
		return
	}
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO incoming_categories (name) VALUES ($1) ON CONFLICT DO NOTHING`, name); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "name": name})
}

// DELETE /api/inletters/categories?name=…: only an administrator; its letters stay, without a category
func inCatDel(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	name := inCatName(r.URL.Query().Get("name"))
	if !me.IsAdmin() || subOff(me, "letters.incoming") || name == "" {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	_, _ = store.Pool.Exec(ctx, `UPDATE incoming_letters SET data = data - 'category' WHERE data->>'category' = $1`, name)
	_, _ = store.Pool.Exec(ctx, `DELETE FROM incoming_categories WHERE name = $1`, name)
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// POST /api/inletters/{id}/category {category}: puts the letter in a category ("" = none)
func inSetCat(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	doc, found := inLoad(r, r.PathValue("id"))
	if !ok {
		return
	}
	if !inRegistrar(me) || !found {
		httpx.Forbidden(w)
		return
	}
	name := inCatName(jsonx.Str(body, "category"))
	if name == "" {
		delete(doc, "category")
	} else {
		doc["category"] = name
		_, _ = store.Pool.Exec(r.Context(), `INSERT INTO incoming_categories (name) VALUES ($1) ON CONFLICT DO NOTHING`, name)
	}
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// DELETE /api/inletters/{id}: only an administrator (the letter and its scan)
func inDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	if !me.IsAdmin() || subOff(me, "letters.incoming") {
		httpx.Forbidden(w)
		return
	}
	if _, err := store.Pool.Exec(r.Context(), `DELETE FROM incoming_letters WHERE id = $1`, id); err != nil {
		internalError(w)
		return
	}
	_ = os.Remove(inScanPath(id))
	_ = os.Remove(inThumbPath(id))
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

func inAtoi(s string) int64 { n, _ := strconv.ParseInt(s, 10, 64); return n }
