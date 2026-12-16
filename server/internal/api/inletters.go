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

func inScanPath(id string) string { return filepath.Join(filesDir(), "in-"+id+".scan") }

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
	httpx.JSON(w, http.StatusOK, map[string]any{"letters": out, "registrar": inRegistrar(me)})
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
		"receivedDate": clip(jsonx.Str(body, "receivedDate"), 20), "summary": clip(jsonx.Str(body, "summary"), 4000),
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
	r.Body = http.MaxBytesReader(w, r.Body, 40<<20)
	tmp := inScanPath(id) + ".part"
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
	if os.Rename(tmp, inScanPath(id)) != nil {
		internalError(w)
		return
	}
	doc["hasFile"], doc["fileName"], doc["fileSize"] = true, clip(r.URL.Query().Get("name"), 120), n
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
	f, err := os.Open(inScanPath(id))
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "فایل اسکن روی سرور نیست.")
		return
	}
	defer f.Close()
	st, _ := f.Stat()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "private, no-store")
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
	mux.HandleFunc("POST /api/inletters", auth.Require(inCreate))
	mux.HandleFunc("PUT /api/inletters/{id}/file", auth.Require(inPutFile))
	mux.HandleFunc("GET /api/inletters/{id}/file", auth.Require(inGetFile))
	mux.HandleFunc("POST /api/inletters/{id}/refer", auth.Require(inRefer))
	mux.HandleFunc("POST /api/inletters/{id}/acted", auth.Require(inActed))
}
