package api

import (
	"net/http"
	"net/url"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// The picture / PDF of the SIGNED contract: once a contract has its register number its text is locked; the scan of the paper that was signed by hand is attached to
// the same contract (several pages are allowed). The bytes sit in the table minutes_scans (the ids never meet: «sc-…» for both, the owner id differs) and the contract
// carries a short list («scans») to show them. People who can open the contract can attach and look; only the secretariat and the administrator remove one.

func contractScanOpen(w http.ResponseWriter, r *http.Request, me auth.User) (string, jsonx.M, bool) {
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return "", nil, false
	}
	id := r.PathValue("id")
	var raw []byte
	var author string
	if store.Pool.QueryRow(r.Context(), `SELECT author_id, data FROM contracts WHERE id = $1`, id).Scan(&author, &raw) != nil {
		httpx.Error(w, http.StatusNotFound, "قرارداد پیدا نشد.")
		return "", nil, false
	}
	data := jsonx.Decode(raw)
	inFlow := false
	if fl, ok := data["flow"].(map[string]any); ok {
		for _, s := range jsonx.Arr(fl, "steps") {
			if m, ok := s.(map[string]any); ok && jsonx.Str(m, "personId") == me.ID() {
				inFlow = true
			}
		}
	}
	if !(contractsSeeAll(me) || author == me.ID() || jsonx.Str(data, "ownerId") == me.ID() || inFlow) {
		httpx.Forbidden(w)
		return "", nil, false
	}
	return id, data, true
}

// POST /api/contracts/{id}/scans?name=...  (the file as the raw body)
func contractScanAdd(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, data, ok := contractScanOpen(w, r, me)
	if !ok {
		return
	}
	if !contractRegistered(jsonx.Str(data, "status")) {
		httpx.Error(w, http.StatusConflict, "تصویر قرارداد امضاشده را فقط به قراردادِ ثبت‌شده در دبیرخانه می‌شود پیوست کرد.")
		return
	}
	if len(jsonx.Arr(data, "scans")) >= 20 {
		httpx.Error(w, http.StatusConflict, "حداکثر ۲۰ پیوست برای یک قرارداد.")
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
		name = "قرارداد امضاشده"
	}
	sid := "sc-" + randomHex(8)
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO minutes_scans (id, minutes_id, name, mime, size, uploaded_by, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, sid, id, name, mime, len(b), me.ID(), b); err != nil {
		internalError(w)
		return
	}
	item := map[string]any{"id": sid, "name": name, "mime": mime, "size": len(b), "at": nowISO(), "by": me.Name(), "byId": me.ID()}
	// the history of the contract remembers it; the text of the contract is not touched
	hist := jsonx.Arr(data, "history")
	hist = append(hist, map[string]any{"at": nowISO(), "byId": me.ID(), "byName": me.Name(), "action": "scan", "note": name})
	data["history"] = hist
	scans := append(jsonx.Arr(data, "scans"), item)
	if _, err := store.Pool.Exec(r.Context(), `UPDATE contracts SET data = jsonb_set(jsonb_set(data, '{scans}', $2::jsonb), '{history}', $3::jsonb), updated_at = now() WHERE id = $1`, id, jsonx.Encode(scans), jsonx.Encode(hist)); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, item)
}

// GET /api/contracts/{id}/scans/{sid}
func contractScanGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id, _, ok := contractScanOpen(w, r, me)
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

// DELETE /api/contracts/{id}/scans/{sid}: the secretariat or the administrator
func contractScanDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !(me.IsAdmin() || contractsSecretariat(me)) {
		httpx.Forbidden(w)
		return
	}
	id, data, ok := contractScanOpen(w, r, me)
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
	_, _ = store.Pool.Exec(r.Context(), `UPDATE contracts SET data = jsonb_set(data, '{scans}', $2::jsonb), updated_at = now() WHERE id = $1`, id, jsonx.Encode(keep))
	httpx.OK(w)
}
