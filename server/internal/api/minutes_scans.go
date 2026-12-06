package api

import (
	"bytes"
	"io"
	"net/http"
	"net/url"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// The SCAN of a signed minutes sheet: after a finalised sheet is printed and signed on paper, the scan (a PDF or a picture) is attached to the same sheet.
// The sheet itself stays locked; the scans are kept in a table of their own, and the sheet only carries a short list («scans») to show them.
// People who can open the sheet (its writer, the people named in it, the administrators) can attach and download; only an administrator removes one.

const minutesScanMax = 12 << 20 // the old fixed limit; the console now sets it («حداکثر حجم پیوست مدارک», default 25 MB)

// attachMaxBytes is the biggest attached file (scan, policy …) the administrator allows: «attachmentMaxMb» of the settings, 25 MB when not set, at most 200 MB
func attachMaxBytes(r *http.Request) int64 {
	mb := jsonx.Int(supportSettings(r.Context()), "attachmentMaxMb")
	if mb <= 0 {
		mb = 25
	}
	if mb > 200 {
		mb = 200
	}
	return int64(mb) << 20
}

// readAttachment reads the raw body of an upload within the allowed size; a file that is too big is answered with a clear message (the rest of what the
// browser is sending is read and thrown away first, so the browser sees the answer and not a broken connection)
func readAttachment(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	max := attachMaxBytes(r)
	tooBig := func() ([]byte, bool) {
		_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, 300<<20))
		httpx.Error(w, http.StatusRequestEntityTooLarge, "حجم فایل بیشتر از "+itoa(int(max>>20))+" مگابایت است؛ فایل را کوچک‌تر کنید یا مدیر در کنسول (تنظیمات ← فایل‌ها و محدودیت‌ها) حد را بالا ببرد.")
		return nil, false
	}
	if r.ContentLength > max {
		return tooBig()
	}
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, max))
	if err != nil {
		return tooBig()
	}
	if len(b) < 16 {
		httpx.Error(w, http.StatusBadRequest, "فایل خالی است.")
		return nil, false
	}
	return b, true
}

func minutesScanKind(b []byte) (string, bool) {
	switch {
	case bytes.HasPrefix(b, []byte("%PDF")):
		return "application/pdf", true
	case bytes.HasPrefix(b, []byte{0xFF, 0xD8, 0xFF}):
		return "image/jpeg", true
	case bytes.HasPrefix(b, []byte{0x89, 'P', 'N', 'G'}):
		return "image/png", true
	case len(b) > 12 && bytes.HasPrefix(b, []byte("RIFF")) && bytes.Equal(b[8:12], []byte("WEBP")):
		return "image/webp", true
	}
	return "", false
}

// the sheet must exist and this person must be allowed to open it
func minutesScanSheet(w http.ResponseWriter, r *http.Request, me auth.User) (id string, data jsonx.M, ok bool) {
	if !minutesAllowed(me) {
		httpx.Forbidden(w)
		return "", nil, false
	}
	id = r.PathValue("id")
	var author string
	var attendees []string
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT author_id, attendee_ids, data FROM minutes WHERE id = $1`, id).Scan(&author, &attendees, &raw) != nil {
		httpx.Error(w, http.StatusNotFound, "صورتجلسه پیدا نشد.")
		return "", nil, false
	}
	if author != me.ID() && !jsonx.Contains(attendees, me.ID()) && !me.IsAdmin() {
		httpx.Forbidden(w)
		return "", nil, false
	}
	return id, jsonx.Decode(raw), true
}

// POST /api/minutes/{id}/scans?name=...  (the file as the raw body)
func minutesScanAdd(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, data, ok := minutesScanSheet(w, r, me)
	if !ok {
		return
	}
	if jsonx.Str(data, "status") != "FINAL" {
		httpx.Error(w, http.StatusConflict, "اسکن امضاشده را فقط به صورتجلسهٔ نهایی‌شده می‌شود پیوست کرد.")
		return
	}
	if len(jsonx.Arr(data, "scans")) >= 20 {
		httpx.Error(w, http.StatusConflict, "حداکثر ۲۰ پیوست برای یک صورتجلسه.")
		return
	}
	b, okRead := readAttachment(w, r)
	if !okRead {
		return
	}
	mime, okType := minutesScanKind(b)
	if !okType {
		httpx.Error(w, http.StatusBadRequest, "فقط PDF یا تصویر (JPG، PNG، WebP) پذیرفته می‌شود.")
		return
	}
	name := strings.TrimSpace(clean(r.URL.Query().Get("name"), 120))
	if n, e := url.QueryUnescape(name); e == nil {
		name = n
	}
	if name == "" {
		name = "اسکن امضاشده"
	}
	sid := "sc-" + randomHex(8)
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO minutes_scans (id, minutes_id, name, mime, size, uploaded_by, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, sid, id, name, mime, len(b), me.ID(), b); err != nil {
		internalError(w)
		return
	}
	item := map[string]any{"id": sid, "name": name, "mime": mime, "size": len(b), "at": nowISO(), "by": me.Name(), "byId": me.ID()}
	if _, err := store.Pool.Exec(r.Context(), `UPDATE minutes SET data = jsonb_set(data, '{scans}', COALESCE(data->'scans', '[]'::jsonb) || $2::jsonb) WHERE id = $1`, id, jsonx.Encode([]any{item})); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, item)
}

// GET /api/minutes/{id}/scans/{sid}
func minutesScanGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, _, ok := minutesScanSheet(w, r, me)
	if !ok {
		return
	}
	var mime string
	var b []byte
	if store.Pool.QueryRow(r.Context(), `SELECT mime, data FROM minutes_scans WHERE id = $1 AND minutes_id = $2`, r.PathValue("sid"), id).Scan(&mime, &b) != nil {
		httpx.Error(w, http.StatusNotFound, "پیوست پیدا نشد.")
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(b)
}

// DELETE /api/minutes/{id}/scans/{sid}: only an administrator
func minutesScanDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !me.IsAdmin() {
		httpx.Forbidden(w)
		return
	}
	id, data, ok := minutesScanSheet(w, r, me)
	if !ok {
		return
	}
	sid := r.PathValue("sid")
	keep := []any{}
	for _, v := range jsonx.Arr(data, "scans") {
		if m, ok := v.(map[string]any); ok && jsonx.Str(m, "id") == sid {
			continue
		}
		keep = append(keep, v)
	}
	if _, err := store.Pool.Exec(r.Context(), `DELETE FROM minutes_scans WHERE id = $1 AND minutes_id = $2`, sid, id); err != nil {
		internalError(w)
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `UPDATE minutes SET data = jsonb_set(data, '{scans}', $2::jsonb) WHERE id = $1`, id, jsonx.Encode(keep))
	httpx.OK(w)
}
