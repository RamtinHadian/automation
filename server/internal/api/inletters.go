package api

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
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
		out = append(out, inNorm(jsonx.Decode(raw)))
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
	return inNorm(jsonx.Decode(d)), true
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

// A letter can carry several scans («files»). The first scan of the older version has the id "0" and keeps its old file names.
func inFilePath(id, fid, ext string) string {
	if fid == "0" {
		return filepath.Join(filesDir(), "in-"+id+"."+ext)
	}
	return filepath.Join(filesDir(), "in-"+id+"-"+fid+"."+ext)
}

// inNorm: turns the old single-scan fields into the list «files»
func inNorm(doc jsonx.M) jsonx.M {
	if _, has := doc["files"]; !has && jsonx.Bool(doc, "hasFile") {
		doc["files"] = []any{map[string]any{"id": "0", "name": jsonx.Str(doc, "fileName"), "type": jsonx.Str(doc, "fileType"), "size": doc["fileSize"],
			"originalSize": doc["originalSize"], "hasThumb": jsonx.Bool(doc, "hasThumb")}}
	}
	doc["hasFile"] = len(jsonx.Arr(doc, "files")) > 0
	return doc
}

func inFileOf(doc jsonx.M, fid string) (map[string]any, bool) {
	for _, x := range jsonx.Arr(doc, "files") {
		if m, ok := x.(map[string]any); ok && jsonx.Str(m, "id") == fid {
			return m, true
		}
	}
	return nil, false
}

var inFidRe = regexp.MustCompile(`^[a-z0-9]{1,12}$`)

// PUT /api/inletters/{id}/file?name=…&type=…&orig=…: adds a scan (answer: its id); ?kind=thumb&fid=… puts the small picture of a scan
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
	q := r.URL.Query()
	thumb := q.Get("kind") == "thumb"
	fid := q.Get("fid")
	var entry map[string]any
	if thumb {
		var found bool
		if entry, found = inFileOf(doc, fid); !found {
			httpx.Error(w, http.StatusBadRequest, "این فایل در نامه نیست.")
			return
		}
	} else {
		if len(jsonx.Arr(doc, "files")) >= 20 {
			httpx.Error(w, http.StatusBadRequest, "برای هر نامه حداکثر ۲۰ فایل می‌شود گذاشت.")
			return
		}
		fid = strconv.FormatInt(time.Now().UnixNano(), 36)
	}
	ext, limit := "scan", int64(40<<20)
	if thumb {
		ext, limit = "thumb", 2<<20
	}
	dst := inFilePath(id, fid, ext)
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
		entry["hasThumb"] = true
	} else {
		doc["files"] = append(jsonx.Arr(doc, "files"), map[string]any{"id": fid, "name": clip(q.Get("name"), 120), "type": clip(q.Get("type"), 60), "size": n, "originalSize": inAtoi(q.Get("orig")), "hasThumb": false})
	}
	inNorm(doc)
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "fid": fid})
}

// GET /api/inletters/{id}/file?fid=…[&kind=thumb]
func inGetFile(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	doc, ok := inLoad(r, id)
	if !ok || !(inRegistrar(me) || inReferredTo(doc, me.ID())) {
		httpx.Forbidden(w)
		return
	}
	fid := r.URL.Query().Get("fid")
	if fid == "" {
		fid = "0"
	}
	entry, found := inFileOf(doc, fid)
	if !found {
		httpx.Error(w, http.StatusNotFound, "فایل اسکن روی سرور نیست.")
		return
	}
	path, ctype := inFilePath(id, fid, "scan"), jsonx.Str(entry, "type")
	if r.URL.Query().Get("kind") == "thumb" {
		path, ctype = inFilePath(id, fid, "thumb"), "image/webp"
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

// DELETE /api/inletters/{id}/file?fid=…: only an administrator
func inDelFile(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	doc, ok := inLoad(r, id)
	fid := r.URL.Query().Get("fid")
	if !ok || !me.IsAdmin() || subOff(me, "letters.incoming") || !inFidRe.MatchString(fid) {
		httpx.Forbidden(w)
		return
	}
	keep := []any{}
	for _, x := range jsonx.Arr(doc, "files") {
		if m, ok := x.(map[string]any); !ok || jsonx.Str(m, "id") != fid {
			keep = append(keep, x)
		}
	}
	doc["files"] = keep
	inNorm(doc)
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	_ = os.Remove(inFilePath(id, fid, "scan"))
	_ = os.Remove(inFilePath(id, fid, "thumb"))
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// PUT /api/inletters/{id}: edits the details of a letter (the secretariat)
func inEdit(w http.ResponseWriter, r *http.Request) {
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
	subject, sender := strings.TrimSpace(jsonx.Str(body, "subject")), strings.TrimSpace(jsonx.Str(body, "senderName"))
	if subject == "" || sender == "" {
		httpx.Error(w, http.StatusBadRequest, "فرستندهٔ نامه و موضوع آن را بنویسید.")
		return
	}
	number := strings.TrimSpace(clip(jsonx.Str(body, "number"), 60))
	if number != "" && number != jsonx.Str(doc, "number") {
		var dup int
		_ = store.Pool.QueryRow(r.Context(), `SELECT count(*) FROM incoming_letters WHERE data->>'number' = $1 AND id <> $2`, number, jsonx.Str(doc, "id")).Scan(&dup)
		if dup > 0 {
			httpx.Error(w, http.StatusConflict, "این شمارهٔ ورود قبلاً ثبت شده است.")
			return
		}
		doc["number"] = number
	}
	doc["subject"], doc["senderName"] = clip(subject, 200), clip(sender, 120)
	doc["senderLetterNo"], doc["letterDate"] = clip(jsonx.Str(body, "senderLetterNo"), 60), clip(jsonx.Str(body, "letterDate"), 20)
	doc["receivedDate"], doc["summary"] = clip(jsonx.Str(body, "receivedDate"), 20), clip(jsonx.Str(body, "summary"), 20000)
	if c := inCatName(jsonx.Str(body, "category")); c == "" {
		delete(doc, "category")
	} else {
		doc["category"] = c
		_, _ = store.Pool.Exec(r.Context(), `INSERT INTO incoming_categories (name) VALUES ($1) ON CONFLICT DO NOTHING`, c)
	}
	doc["editedAt"], doc["editedByName"] = icNowStr(), me.Name()
	if inSave(r, doc) != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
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
	mux.HandleFunc("POST /api/inletters/ai-fill", auth.Require(inAiFill))
	mux.HandleFunc("POST /api/inletters/categories", auth.Require(inCatAdd))
	mux.HandleFunc("DELETE /api/inletters/categories", auth.Require(inCatDel))
	mux.HandleFunc("POST /api/inletters/categories/rename", auth.Require(inCatRename))
	mux.HandleFunc("POST /api/inletters/{id}/category", auth.Require(inSetCat))
	mux.HandleFunc("DELETE /api/inletters/{id}", auth.Require(inDelete))
	mux.HandleFunc("POST /api/inletters", auth.Require(inCreate))
	mux.HandleFunc("PUT /api/inletters/{id}/file", auth.Require(inPutFile))
	mux.HandleFunc("GET /api/inletters/{id}/file", auth.Require(inGetFile))
	mux.HandleFunc("DELETE /api/inletters/{id}/file", auth.Require(inDelFile))
	mux.HandleFunc("PUT /api/inletters/{id}", auth.Require(inEdit))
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

// DELETE /api/inletters/categories?name=…&moveTo=…|none=1: only an administrator. A category that still holds letters is deleted only when it is said where
// the letters go (another category, a new one, or «none»); they are moved first, then the category is removed.
func inCatDel(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	q := r.URL.Query()
	name := inCatName(q.Get("name"))
	if !me.IsAdmin() || subOff(me, "letters.incoming") || name == "" {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	var n int
	_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM incoming_letters WHERE data->>'category' = $1`, name).Scan(&n)
	to := inCatName(q.Get("moveTo"))
	if n > 0 && to == "" && q.Get("none") != "1" {
		httpx.Error(w, http.StatusBadRequest, "این دسته نامه دارد؛ بگویید نامه‌هایش به کدام دسته بروند.")
		return
	}
	if to == name {
		httpx.Error(w, http.StatusBadRequest, "نامه‌ها را باید به دستهٔ دیگری ببرید.")
		return
	}
	if to != "" {
		_, _ = store.Pool.Exec(ctx, `INSERT INTO incoming_categories (name) VALUES ($1) ON CONFLICT DO NOTHING`, to)
		if _, err := store.Pool.Exec(ctx, `UPDATE incoming_letters SET data = jsonb_set(data, '{category}', to_jsonb($2::text)) WHERE data->>'category' = $1`, name, to); err != nil {
			internalError(w)
			return
		}
	} else if _, err := store.Pool.Exec(ctx, `UPDATE incoming_letters SET data = data - 'category' WHERE data->>'category' = $1`, name); err != nil {
		internalError(w)
		return
	}
	_, _ = store.Pool.Exec(ctx, `DELETE FROM incoming_categories WHERE name = $1`, name)
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "moved": n})
}

// POST /api/inletters/categories/rename {name, to}: renames a category (the secretariat); an existing name merges the two
func inCatRename(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	from, to := inCatName(jsonx.Str(body, "name")), inCatName(jsonx.Str(body, "to"))
	if !inRegistrar(me) || from == "" || to == "" {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	if from != to {
		_, _ = store.Pool.Exec(ctx, `INSERT INTO incoming_categories (name) VALUES ($1) ON CONFLICT DO NOTHING`, to)
		if _, err := store.Pool.Exec(ctx, `UPDATE incoming_letters SET data = jsonb_set(data, '{category}', to_jsonb($2::text)) WHERE data->>'category' = $1`, from, to); err != nil {
			internalError(w)
			return
		}
		_, _ = store.Pool.Exec(ctx, `DELETE FROM incoming_categories WHERE name = $1`, from)
	}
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
	doc, _ := inLoad(r, id)
	if _, err := store.Pool.Exec(r.Context(), `DELETE FROM incoming_letters WHERE id = $1`, id); err != nil {
		internalError(w)
		return
	}
	for _, x := range jsonx.Arr(doc, "files") {
		if m, ok := x.(map[string]any); ok && inFidRe.MatchString(jsonx.Str(m, "id")) {
			_ = os.Remove(inFilePath(id, jsonx.Str(m, "id"), "scan"))
			_ = os.Remove(inFilePath(id, jsonx.Str(m, "id"), "thumb"))
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

func inAtoi(s string) int64 { n, _ := strconv.ParseInt(s, 10, 64); return n }

const inAiPrompt = `تو دبیرخانهٔ یک شرکت ایرانی هستی. یک نامهٔ رسمیِ رسیده از بیرون شرکت را می‌خوانی و اطلاعات ثبت آن را درمی‌آوری.
فقط از چیزی که در نامه هست استفاده کن؛ اگر چیزی در نامه نبود، رشتهٔ خالی بگذار و حدس نزن.
خروجی فقط یک JSON معتبر باشد، بدون هیچ متن اضافه، با این کلیدها:
{"senderName":"نام شرکت یا سازمان یا شخص فرستنده","subject":"موضوع نامه در یک جملهٔ کوتاه","senderLetterNo":"شمارهٔ نامه نزد فرستنده","letterDate":"تاریخ نامه به شمسی به شکل 1405/09/20","summary":"خلاصهٔ روان و دقیق نامه در ۳ تا ۶ جمله: چه می‌خواهند، چه مبلغ و مهلت و درخواستی هست","category":"یکی از دسته‌های موجود که با فرستنده می‌خواند، وگرنه نام فرستنده به‌عنوان دستهٔ پیشنهادی","urgent":false}
اگر نامه مهلت یا درخواست فوری دارد urgent را true بگذار.`

// POST /api/inletters/ai-fill {text, image, categories}: the AI reads the text (or the picture) of a letter and gives the fields of the register back; only text is returned
func inAiFill(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !inRegistrar(me) {
		httpx.Forbidden(w)
		return
	}
	if aiDenied(w, me, "ai.incoming") {
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	key, model := aiPick(supportSettings(ctx), "incoming")
	if key == "" || model == "" {
		httpx.Error(w, http.StatusBadRequest, "هوش مصنوعی هنوز راه‌اندازی نشده است. مدیر سیستم کلید API و نام مدل را در تنظیمات (برگهٔ هوش مصنوعی) وارد کند.")
		return
	}
	text, image := strings.TrimSpace(jsonx.Str(body, "text")), jsonx.Str(body, "image")
	if text == "" && !strings.HasPrefix(image, "data:image/") {
		httpx.Error(w, http.StatusBadRequest, "متن یا تصویر نامه را بدهید.")
		return
	}
	if len(image) > 3<<20 {
		httpx.Error(w, http.StatusBadRequest, "تصویر برای خواندن خیلی بزرگ است.")
		return
	}
	cats := strings.Join(jsonx.Strings(body, "categories"), "، ")
	head := "دسته‌های موجود: " + clip(cats, 600) + "\n\n"
	var user any = head + "متن نامه:\n" + clip(text, 9000)
	if strings.HasPrefix(image, "data:image/") {
		parts := []any{map[string]any{"type": "text", "text": head + "نامه به‌صورت تصویر است؛ آن را بخوان." + func() string {
			if text != "" {
				return "\nمتن استخراج‌شده:\n" + clip(text, 6000)
			}
			return ""
		}()}, map[string]any{"type": "image_url", "image_url": map[string]any{"url": image}}}
		user = parts
	}
	cctx, cancel := context.WithTimeout(ctx, 100*time.Second)
	defer cancel()
	out, err := aiChatOpts(cctx, key, model, []aiMsg{{Role: "system", Content: inAiPrompt}, {Role: "user", Content: user}}, 900, 90*time.Second)
	if err != nil {
		msg := err.Error()
		if strings.HasPrefix(image, "data:image/") {
			msg += " (اگر مدل انتخاب‌شده تصویر را نمی‌خواند، متن نامه را بچسبانید یا مدلی با قابلیت دیدن تصویر انتخاب کنید.)"
		}
		httpx.Error(w, http.StatusBadGateway, "خواندن نامه انجام نشد: "+msg)
		return
	}
	d := parseLooseJSON(out)
	if d == nil || (jsonx.Str(d, "subject") == "" && jsonx.Str(d, "summary") == "") {
		httpx.Error(w, http.StatusBadGateway, "پاسخ هوش مصنوعی قابل خواندن نبود؛ دوباره امتحان کنید.")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"senderName": clip(jsonx.Str(d, "senderName"), 120), "subject": clip(jsonx.Str(d, "subject"), 200),
		"senderLetterNo": clip(jsonx.Str(d, "senderLetterNo"), 60), "letterDate": clip(jsonx.Str(d, "letterDate"), 20),
		"summary": clip(jsonx.Str(d, "summary"), 4000), "category": inCatName(jsonx.Str(d, "category")), "urgent": jsonx.Bool(d, "urgent")})
}
