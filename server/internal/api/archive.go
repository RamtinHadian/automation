package api

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// The letter archive («بایگانی», in «نامه‌نگاری»): folders with sub-folders (up to three levels) and the letters filed in them. Any letter a person can see
// (incoming, internal, official) can be filed; the entry is a copy of the letter's number, subject and parties, so the letter itself is never touched.
// The keepers (administrators, the CEO, the incoming-letters secretariat) see the whole archive and manage the folders; everybody else sees what they filed.
// Only an administrator deletes a folder, and only after the letters (and sub-folders) in it have been moved.

const archiveMaxDepth = 3

func archiveKeeper(me auth.User) bool {
	return !subOff(me, "letters.archive") && (me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters") || jsonx.Bool(me.M, "canRegisterIncoming"))
}

type arFolder struct{ id, parent string }

func arFolders(ctx context.Context) map[string]arFolder {
	out := map[string]arFolder{}
	if rows, err := store.Pool.Query(ctx, `SELECT id, parent_id FROM archive_folders`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var f arFolder
			if rows.Scan(&f.id, &f.parent) == nil {
				out[f.id] = f
			}
		}
	}
	return out
}

func arDepth(all map[string]arFolder, id string) int {
	d := 0
	for id != "" && d < 10 {
		f, ok := all[id]
		if !ok {
			break
		}
		d++
		id = f.parent
	}
	return d
}

// GET /api/archive
func arList(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	ctx := r.Context()
	folders := []jsonx.M{}
	if rows, err := store.Pool.Query(ctx, `SELECT id, parent_id, name FROM archive_folders ORDER BY name`); err == nil {
		for rows.Next() {
			var id, parent, name string
			if rows.Scan(&id, &parent, &name) == nil {
				folders = append(folders, jsonx.M{"id": id, "parentId": parent, "name": name})
			}
		}
		rows.Close()
	}
	q, args := `SELECT id, folder_id, kind, ref_id, archived_by, data, created_at FROM archive_items WHERE archived_by = $1 ORDER BY created_at DESC LIMIT 3000`, []any{me.ID()}
	if archiveKeeper(me) {
		q, args = `SELECT id, folder_id, kind, ref_id, archived_by, data, created_at FROM archive_items WHERE $1 <> '' ORDER BY created_at DESC LIMIT 3000`, []any{me.ID()}
	}
	items := []jsonx.M{}
	if rows, err := store.Pool.Query(ctx, q, args...); err == nil {
		for rows.Next() {
			var id, folder, kind, ref, by string
			var raw []byte
			var at time.Time
			if rows.Scan(&id, &folder, &kind, &ref, &by, &raw, &at) == nil {
				it := jsonx.Decode(raw)
				it["id"], it["folderId"], it["kind"], it["refId"], it["byId"], it["at"] = id, folder, kind, ref, by, at.UTC().Format("2006-01-02T15:04:05.000Z")
				it["mine"] = by == me.ID()
				items = append(items, it)
			}
		}
		rows.Close()
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"folders": folders, "items": items, "keeper": archiveKeeper(me), "canDelete": me.IsAdmin() && !subOff(me, "letters.archive")})
}

// POST /api/archive/folders {name, parentId}
func arFolderAdd(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	name := inCatName(jsonx.Str(body, "name"))
	parent := jsonx.Str(body, "parentId")
	if !archiveKeeper(me) || name == "" {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	all := arFolders(ctx)
	if parent != "" {
		if _, ok := all[parent]; !ok {
			httpx.Error(w, http.StatusBadRequest, "دستهٔ بالایی پیدا نشد.")
			return
		}
		if arDepth(all, parent) >= archiveMaxDepth {
			httpx.Error(w, http.StatusBadRequest, "بیشتر از سه سطح دسته و زیردسته نمی‌شود ساخت.")
			return
		}
	}
	var dup int
	_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM archive_folders WHERE parent_id = $1 AND name = $2`, parent, name).Scan(&dup)
	if dup > 0 {
		httpx.Error(w, http.StatusConflict, "در همین جا دسته‌ای با این نام هست.")
		return
	}
	id := "af-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	if _, err := store.Pool.Exec(ctx, `INSERT INTO archive_folders (id, parent_id, name) VALUES ($1, $2, $3)`, id, parent, name); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

// POST /api/archive/folders/{id}/rename {name}
func arFolderRename(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	name := inCatName(jsonx.Str(body, "name"))
	if !archiveKeeper(me) || name == "" {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	var parent string
	if store.Pool.QueryRow(ctx, `SELECT parent_id FROM archive_folders WHERE id = $1`, r.PathValue("id")).Scan(&parent) != nil {
		httpx.Error(w, http.StatusNotFound, "دسته پیدا نشد.")
		return
	}
	var dup int
	_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM archive_folders WHERE parent_id = $1 AND name = $2 AND id <> $3`, parent, name, r.PathValue("id")).Scan(&dup)
	if dup > 0 {
		httpx.Error(w, http.StatusConflict, "در همین جا دسته‌ای با این نام هست.")
		return
	}
	_, _ = store.Pool.Exec(ctx, `UPDATE archive_folders SET name = $2 WHERE id = $1`, r.PathValue("id"), name)
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// DELETE /api/archive/folders/{id}?moveTo=<folder id>|none=1: administrators only; the letters are moved first (to another folder or «unfiled»), sub-folders must be gone
func arFolderDel(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	q := r.URL.Query()
	if !me.IsAdmin() || subOff(me, "letters.archive") {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	all := arFolders(ctx)
	if _, ok := all[id]; !ok {
		httpx.Error(w, http.StatusNotFound, "دسته پیدا نشد.")
		return
	}
	for _, f := range all {
		if f.parent == id {
			httpx.Error(w, http.StatusBadRequest, "این دسته زیردسته دارد؛ اول زیردسته‌ها را جابه‌جا یا پاک کنید.")
			return
		}
	}
	var n int
	_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM archive_items WHERE folder_id = $1`, id).Scan(&n)
	to := q.Get("moveTo")
	if n > 0 && to == "" && q.Get("none") != "1" {
		httpx.Error(w, http.StatusBadRequest, "این دسته نامه دارد؛ بگویید نامه‌هایش به کدام دسته بروند.")
		return
	}
	if to != "" {
		if _, ok := all[to]; !ok || to == id {
			httpx.Error(w, http.StatusBadRequest, "دستهٔ مقصد درست نیست.")
			return
		}
	}
	if _, err := store.Pool.Exec(ctx, `UPDATE archive_items SET folder_id = $2 WHERE folder_id = $1`, id, to); err != nil {
		internalError(w)
		return
	}
	_, _ = store.Pool.Exec(ctx, `DELETE FROM archive_folders WHERE id = $1`, id)
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "moved": n})
}

// arSnapshot: what is written about the letter in the archive, taken from the server's own copy; false when this person may not see that letter
func arSnapshot(r *http.Request, me auth.User, kind, ref string) (jsonx.M, bool) {
	ctx := r.Context()
	switch kind {
	case "incoming":
		var d []byte
		if store.Pool.QueryRow(ctx, `SELECT data FROM incoming_letters WHERE id = $1`, ref).Scan(&d) != nil {
			return nil, false
		}
		doc := jsonx.Decode(d)
		if !(inRegistrar(me) || inReferredTo(doc, me.ID())) {
			return nil, false
		}
		return jsonx.M{"number": jsonx.Str(doc, "number"), "subject": jsonx.Str(doc, "subject"), "party": jsonx.Str(doc, "senderName"), "date": jsonx.Str(doc, "receivedDate")}, true
	case "internal":
		var d []byte
		var people []string
		if store.Pool.QueryRow(ctx, `SELECT data, people FROM internal_letters WHERE id = $1`, ref).Scan(&d, &people) != nil {
			return nil, false
		}
		if !jsonx.Contains(people, me.ID()) && !icAuditor(me) {
			return nil, false
		}
		doc := jsonx.Decode(d)
		return jsonx.M{"number": jsonx.Str(doc, "number"), "subject": jsonx.Str(doc, "subject"), "party": jsonx.Str(doc, "senderName") + " ← " + jsonx.Str(doc, "toName"), "date": jsonx.Str(doc, "createdAt")}, true
	case "official":
		if !canReadTransfer(r, me, ref) {
			return nil, false
		}
		var d []byte
		if store.Pool.QueryRow(ctx, `SELECT data FROM transfers WHERE id = $1`, ref).Scan(&d) != nil {
			return nil, false
		}
		doc := jsonx.Decode(d)
		subj := jsonx.Str(doc, "subject")
		if subj == "" {
			subj = jsonx.Str(doc, "fileName")
		}
		party := jsonx.Str(doc, "senderName")
		if to := jsonx.Str(doc, "receiverName"); to != "" {
			party += " ← " + to
		}
		return jsonx.M{"number": jsonx.Str(doc, "letterNumber"), "subject": subj, "party": party, "date": jsonx.Str(doc, "createdAt")}, true
	}
	return nil, false
}

// POST /api/archive/items {kind, refId, folderId, note}: files a letter (filing it again moves it)
func arItemAdd(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	kind, ref, folder := jsonx.Str(body, "kind"), jsonx.Str(body, "refId"), jsonx.Str(body, "folderId")
	if subOff(me, "letters.archive") {
		httpx.Forbidden(w)
		return
	}
	snap, ok := arSnapshot(r, me, kind, ref)
	if !ok {
		httpx.Forbidden(w)
		return
	}
	if folder != "" {
		if _, ok := arFolders(r.Context())[folder]; !ok {
			httpx.Error(w, http.StatusBadRequest, "این دسته پیدا نشد.")
			return
		}
	}
	snap["note"] = clip(jsonx.Str(body, "note"), 500)
	snap["byName"] = me.Name()
	id := "ai-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO archive_items (id, folder_id, kind, ref_id, archived_by, data) VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (kind, ref_id) DO UPDATE SET folder_id = EXCLUDED.folder_id, data = EXCLUDED.data, archived_by = EXCLUDED.archived_by`, id, folder, kind, ref, me.ID(), snap); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

func arItemOwner(r *http.Request, me auth.User, id string) bool {
	var by string
	if store.Pool.QueryRow(r.Context(), `SELECT archived_by FROM archive_items WHERE id = $1`, id).Scan(&by) != nil {
		return false
	}
	return by == me.ID() || archiveKeeper(me)
}

// POST /api/archive/items/{id}/move {folderId}
func arItemMove(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	folder := jsonx.Str(body, "folderId")
	if !arItemOwner(r, me, r.PathValue("id")) {
		httpx.Forbidden(w)
		return
	}
	if folder != "" {
		if _, ok := arFolders(r.Context())[folder]; !ok {
			httpx.Error(w, http.StatusBadRequest, "این دسته پیدا نشد.")
			return
		}
	}
	_, _ = store.Pool.Exec(r.Context(), `UPDATE archive_items SET folder_id = $2 WHERE id = $1`, r.PathValue("id"), folder)
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// DELETE /api/archive/items/{id}: takes the letter out of the archive (the letter itself stays where it is)
func arItemDel(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !arItemOwner(r, me, r.PathValue("id")) {
		httpx.Forbidden(w)
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM archive_items WHERE id = $1`, r.PathValue("id"))
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

func registerArchive(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/archive", auth.Require(arList))
	mux.HandleFunc("POST /api/archive/folders", auth.Require(arFolderAdd))
	mux.HandleFunc("POST /api/archive/folders/{id}/rename", auth.Require(arFolderRename))
	mux.HandleFunc("DELETE /api/archive/folders/{id}", auth.Require(arFolderDel))
	mux.HandleFunc("POST /api/archive/items", auth.Require(arItemAdd))
	mux.HandleFunc("POST /api/archive/items/{id}/move", auth.Require(arItemMove))
	mux.HandleFunc("DELETE /api/archive/items/{id}", auth.Require(arItemDel))
}
