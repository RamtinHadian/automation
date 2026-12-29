package api

import (
	"net/http"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// Task view history: who opened a task, when, and how many seconds it stayed open.
// The window sends a "visit" when it opens and again every half minute and when it closes; one window = one session (the same session id is updated, not added).
// The history is kept apart from the task itself (settings key «taskViews:<id>») so saving the task never overwrites it.
// The admin, the maker and the unit manager see every person's visits; a person who only works on the task sees their own.

func registerTaskViews(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/task-views/{id}", auth.Require(func(w http.ResponseWriter, r *http.Request) { viewVisit(w, r, "taskViews:", taskViewAccess) }))
	mux.HandleFunc("GET /api/task-views/{id}", auth.Require(func(w http.ResponseWriter, r *http.Request) { viewVisitsGet(w, r, "taskViews:", taskViewAccess) }))
	mux.HandleFunc("POST /api/letter-views/{id}", auth.Require(func(w http.ResponseWriter, r *http.Request) { viewVisit(w, r, "letterViews:", letterViewAccess) }))
	mux.HandleFunc("GET /api/letter-views/{id}", auth.Require(func(w http.ResponseWriter, r *http.Request) { viewVisitsGet(w, r, "letterViews:", letterViewAccess) }))
}

// taskViewAccess: may this person open the task at all, and may they see everybody's visits?
func taskViewAccess(r *http.Request, me auth.User, id string) (open, all bool) {
	ctx := r.Context()
	if !me.CanUseTasks() {
		return false, false
	}
	var creator string
	var assignees []string
	var raw []byte
	if err := store.Pool.QueryRow(ctx, `SELECT COALESCE(creator_id, ''), assignee_ids, data FROM tasks WHERE id = $1`, id).Scan(&creator, &assignees, &raw); err != nil {
		return false, false
	}
	people := append([]string{creator}, assignees...)
	for _, v := range jsonx.Arr(jsonx.Decode(raw), "reviewerIds") {
		if s, ok := v.(string); ok {
			people = append(people, s)
		}
	}
	all = me.IsAdmin() || creator == me.ID() || isManagerOf(managedStaff(ctx, me.ID()), people...)
	// the final approver and the people named in a comment may open the task too
	doc := jsonx.Decode(raw)
	extra := append([]string{jsonx.Str(doc, "approverId")}, jsonx.Strings(doc, "watcherIds")...)
	return all || jsonx.Contains(people, me.ID()) || jsonx.Contains(extra, me.ID()), all
}

type viewAccessFn func(r *http.Request, me auth.User, id string) (open, all bool)

// letterViewAccess: the maker, the receivers and the top admin may open a letter; the maker, the admin and the CEO see everybody's visits.
func letterViewAccess(r *http.Request, me auth.User, id string) (open, all bool) {
	var sender string
	var recipients []string
	if err := store.Pool.QueryRow(r.Context(), `SELECT COALESCE(sender_id, ''), recipient_ids FROM transfers WHERE id = $1`, id).Scan(&sender, &recipients); err != nil {
		return false, false
	}
	all = me.IsAdmin() || sender == me.ID() || jsonx.Bool(me.M, "canSignOfficialLetters")
	return all || jsonx.Contains(recipients, me.ID()), all
}

// viewVisit: one window = one session (the same session id is updated, not added).
func viewVisit(w http.ResponseWriter, r *http.Request, prefix string, access viewAccessFn) {
	me := auth.Current(r)
	id := r.PathValue("id")
	open, _ := access(r, me, id)
	if !open {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	sid := whText(body, "sid", 40)
	secs, _ := whNum(body, "seconds")
	if sid == "" || secs < 0 || secs > 12*3600 {
		httpx.Error(w, http.StatusBadRequest, "اطلاعات بازدید نامعتبر است.")
		return
	}
	key := prefix + id
	tx, err := store.Pool.Begin(r.Context())
	if err != nil {
		internalError(w)
		return
	}
	defer tx.Rollback(r.Context())
	_, _ = tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtext($1))`, key)
	var raw []byte
	_ = tx.QueryRow(r.Context(), `SELECT data FROM settings WHERE key = $1`, key).Scan(&raw)
	doc := jsonx.Decode(raw)
	list := jsonx.Arr(doc, "sessions")
	found := false
	for _, x := range list {
		if m, ok := x.(map[string]any); ok && jsonx.Str(m, "sid") == sid && jsonx.Str(m, "userId") == me.ID() {
			m["seconds"] = secs
			m["last"] = time.Now().UTC().Format(time.RFC3339)
			found = true
		}
	}
	if !found {
		now := time.Now().UTC().Format(time.RFC3339)
		list = append(list, map[string]any{"sid": sid, "userId": me.ID(), "userName": me.Name(), "at": now, "last": now, "seconds": secs})
		if len(list) > 300 {
			list = list[len(list)-300:]
		}
	}
	doc["sessions"] = list
	if _, err := tx.Exec(r.Context(), `INSERT INTO settings (key, data) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET data = $2::jsonb`, key, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	if tx.Commit(r.Context()) != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

func viewVisitsGet(w http.ResponseWriter, r *http.Request, prefix string, access viewAccessFn) {
	me := auth.Current(r)
	id := r.PathValue("id")
	open, all := access(r, me, id)
	if !open {
		httpx.Forbidden(w)
		return
	}
	out := []any{}
	for _, x := range jsonx.Arr(settingDoc(r.Context(), prefix+id), "sessions") {
		if m, ok := x.(map[string]any); ok && (all || strings.EqualFold(jsonx.Str(m, "userId"), me.ID())) {
			out = append(out, m)
		}
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"sessions": out, "all": all})
}
