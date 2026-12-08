package api

import (
	"context"
	"net/http"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// A contract in circulation may wait for a person who is no longer there (switched off, or removed). Then the circulation PAUSES: the contract gets
// flow.blocked, the system administrators are alerted and asked «who takes his place?», the writer and the owner are told that the administrator follows it up.
// The administrator names a replacement (POST /api/contracts/{id}/reassign); the step goes to that person, who is notified, and it shows in their list as their turn.

// contractPersonGone is true when the user is switched off or does not exist any more
func contractPersonGone(ctx context.Context, id string) bool {
	var active string
	if store.Pool.QueryRow(ctx, `SELECT COALESCE(data->>'isActive', 'true') FROM users WHERE id = $1`, id).Scan(&active) != nil {
		return true
	}
	return active == "false"
}

func contractAdminIDs(ctx context.Context) []string {
	rows, err := store.Pool.Query(ctx, `SELECT id FROM users WHERE COALESCE(data->>'isActive', 'true') <> 'false' AND data->>'role' = 'SUPER_ADMIN'`)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			out = append(out, id)
		}
	}
	return out
}

// contractCheckStuck pauses a circulation whose current person is gone. It returns true when the contract was changed (the data map is updated in place).
// A pause is also lifted again when the person is back (switched on).
func contractCheckStuck(ctx context.Context, id string, data jsonx.M) bool {
	if jsonx.Str(data, "status") != "REVIEW" {
		return false
	}
	flow := jsonx.Sub(data, "flow")
	steps := jsonx.Arr(flow, "steps")
	cur := jsonx.Int(flow, "current")
	if len(flow) == 0 || cur < 0 || cur >= len(steps) {
		return false
	}
	step, _ := steps[cur].(map[string]any)
	pid := jsonx.Str(step, "personId")
	gone := contractPersonGone(ctx, pid)
	blocked := len(jsonx.Sub(flow, "blocked")) > 0
	switch {
	case gone && !blocked:
		flow["blocked"] = map[string]any{"since": nowISO(), "personId": pid, "personName": jsonx.Str(step, "personName"), "stepTitle": jsonx.Str(step, "title")}
		data["flow"] = flow
		data["history"] = append(jsonx.Arr(data, "history"), map[string]any{"at": nowISO(), "by": "سیستم", "action": "flow:blocked", "note": clean(jsonx.Str(step, "personName")+" ("+jsonx.Str(step, "title")+")", 200)})
	case !gone && blocked:
		delete(flow, "blocked")
		data["flow"] = flow
		data["history"] = append(jsonx.Arr(data, "history"), map[string]any{"at": nowISO(), "by": "سیستم", "action": "flow:resumed", "note": ""})
	default:
		return false
	}
	if _, err := store.Pool.Exec(ctx, `UPDATE contracts SET data = $2::jsonb, updated_at = now() WHERE id = $1`, id, jsonx.Encode(data)); err != nil {
		return false
	}
	title := clean(jsonx.Str(data, "title"), 100)
	ref := contractRef(id)
	if gone {
		if ids := contractAdminIDs(ctx); len(ids) > 0 {
			notify.Notify(ctx, ids, notify.Note{Kind: "file", Label: "قرارداد", Title: "گردش قرارداد متوقف شد: «" + jsonx.Str(step, "personName") + "» دیگر نیست؛ به‌جای او چه کسی؟", Body: "قرارداد: " + title + " — مرحلهٔ «" + jsonx.Str(step, "title") + "». نام جایگزین را در پنجرهٔ قرارداد انتخاب کنید.", Ref: ref}, "")
		}
		notify.Notify(ctx, []string{jsonx.Str(data, "authorId"), jsonx.Str(data, "ownerId")}, notify.Note{Kind: "file", Label: "قرارداد", Title: "گردش قرارداد «" + title + "» موقتاً متوقف شد", Body: "«" + jsonx.Str(step, "personName") + "» دیگر در سیستم نیست. مدیر سیستم برای تعیین جایگزین پیگیری می‌کند.", Ref: ref}, "")
	}
	return true
}

// POST /api/contracts/{id}/reassign {personId}: the administrator names the person who takes the place of the missing one
func contractsReassign(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !me.IsAdmin() {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	pid := strings.TrimSpace(jsonx.Str(body, "personId"))
	ctx := r.Context()
	if pid == "" || contractPersonGone(ctx, pid) {
		httpx.Error(w, http.StatusBadRequest, "این فرد فعال نیست؛ یک نفر فعال انتخاب کنید.")
		return
	}
	id := r.PathValue("id")
	tx, data, author, ok := lockContract(ctx, w, id)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	if jsonx.Str(data, "status") != "REVIEW" {
		httpx.Error(w, http.StatusConflict, "این قرارداد در گردش نیست.")
		return
	}
	flow := jsonx.Sub(data, "flow")
	steps := jsonx.Arr(flow, "steps")
	cur := jsonx.Int(flow, "current")
	if cur < 0 || cur >= len(steps) {
		httpx.Error(w, http.StatusConflict, "گردش قرارداد نادرست است.")
		return
	}
	step, _ := steps[cur].(map[string]any)
	old := jsonx.Str(step, "personName")
	if !contractPersonGone(ctx, jsonx.Str(step, "personId")) {
		httpx.Error(w, http.StatusConflict, "کسی که نوبتش است هنوز فعال است؛ جایگزینی لازم نیست.")
		return
	}
	name := pid
	_ = store.Pool.QueryRow(ctx, `SELECT COALESCE(data->>'fullName', data->>'name', id) FROM users WHERE id = $1`, pid).Scan(&name)
	step["personId"] = pid
	step["personName"] = name
	step["replaced"] = old
	delete(flow, "blocked")
	flow["steps"] = steps
	data["flow"] = flow
	addContractHistory(data, me, "flow:reassigned", old+" ← "+name)
	if !saveLocked(ctx, w, tx, id, data) {
		return
	}
	title := clean(jsonx.Str(data, "title"), 100)
	notify.Notify(ctx, []string{pid}, notify.Note{Kind: "file", Label: "قرارداد", Title: "قرارداد «" + title + "» به‌جای " + old + " برای نظر و تأیید شما آمد", Body: "مرحلهٔ «" + jsonx.Str(step, "title") + "» — نوبت شماست.", Ref: contractRef(id)}, me.ID())
	notify.Notify(ctx, []string{author, jsonx.Str(data, "ownerId")}, notify.Note{Kind: "file", Label: "قرارداد", Title: "گردش قرارداد «" + title + "» ادامه یافت", Body: name + " جایگزین " + old + " شد.", Ref: contractRef(id)}, me.ID())
	httpx.OK(w)
}
