package api

import (
	"io"
	"net/http"
	"net/url"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// The scans (PDF or pictures) of the papers of a deadline: the insurance policy, the car card… Only the owner of the deadline can add, see or remove them.

func deadlineOwn(w http.ResponseWriter, r *http.Request, me auth.User) (string, jsonx.M, bool) {
	id := r.PathValue("id")
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM reminder_deadlines WHERE id = $1 AND user_id = $2`, id, me.ID()).Scan(&raw) != nil {
		httpx.Error(w, http.StatusNotFound, "سررسید پیدا نشد (اول آن را ذخیره کنید).")
		return "", nil, false
	}
	return id, jsonx.Decode(raw), true
}

func deadlineFileAdd(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, data, ok := deadlineOwn(w, r, me)
	if !ok {
		return
	}
	if len(jsonx.Arr(data, "files")) >= 20 {
		httpx.Error(w, http.StatusConflict, "حداکثر ۲۰ پیوست برای یک سررسید.")
		return
	}
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, minutesScanMax))
	if err != nil || len(b) < 16 {
		httpx.Error(w, http.StatusBadRequest, "فایل خالی است یا بیش از ۱۲ مگابایت است.")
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
		name = "مدرک"
	}
	fid := "df-" + randomHex(8)
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO deadline_files (id, deadline_id, user_id, name, mime, size, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, fid, id, me.ID(), name, mime, len(b), b); err != nil {
		internalError(w)
		return
	}
	item := map[string]any{"id": fid, "name": name, "mime": mime, "size": len(b), "at": nowISO()}
	if _, err := store.Pool.Exec(r.Context(), `UPDATE reminder_deadlines SET data = jsonb_set(data, '{files}', COALESCE(data->'files', '[]'::jsonb) || $2::jsonb) WHERE id = $1`, id, jsonx.Encode([]any{item})); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, item)
}

func deadlineFileGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, _, ok := deadlineOwn(w, r, me)
	if !ok {
		return
	}
	var mime string
	var b []byte
	if store.Pool.QueryRow(r.Context(), `SELECT mime, data FROM deadline_files WHERE id = $1 AND deadline_id = $2`, r.PathValue("fid"), id).Scan(&mime, &b) != nil {
		httpx.Error(w, http.StatusNotFound, "پیوست پیدا نشد.")
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(b)
}

func deadlineFileDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, data, ok := deadlineOwn(w, r, me)
	if !ok {
		return
	}
	fid := r.PathValue("fid")
	keep := []any{}
	for _, v := range jsonx.Arr(data, "files") {
		if m, ok := v.(map[string]any); ok && jsonx.Str(m, "id") == fid {
			continue
		}
		keep = append(keep, v)
	}
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM deadline_files WHERE id = $1 AND deadline_id = $2`, fid, id)
	_, _ = store.Pool.Exec(r.Context(), `UPDATE reminder_deadlines SET data = jsonb_set(data, '{files}', $2::jsonb) WHERE id = $1`, id, jsonx.Encode(keep))
	httpx.OK(w)
}
