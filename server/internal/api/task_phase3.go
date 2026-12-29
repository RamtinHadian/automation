package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// Phase 3 of the task menu: request forms (an employee fills a form, a task is made for the right person), tasks made by the system
// from events of other menus (a new warranty request, a sale moving on, a proforma issued), and the notice that a prerequisite is done.

func registerTaskPhase3(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/task-forms", auth.Require(taskFormsGet))
	mux.HandleFunc("PUT /api/task-forms", auth.Require(taskFormsPut))
	mux.HandleFunc("POST /api/task-forms/{id}/submit", auth.Require(taskFormSubmit))
	mux.HandleFunc("GET /api/task-auto", auth.Require(taskAutoGet))
	mux.HandleFunc("PUT /api/task-auto", auth.Require(taskAutoPut))
}

func canSetupTasks(me auth.User) bool {
	return me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters")
}

// ---------------- request forms ----------------

func taskFormsGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !me.CanUseTasks() {
		httpx.Forbidden(w)
		return
	}
	items := jsonx.Arr(settingDoc(r.Context(), "taskForms"), "items")
	if items == nil {
		items = []any{}
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"forms": items, "canSetup": canSetupTasks(me)})
}

// taskFormClean keeps only what a form may hold.
func taskFormClean(raw map[string]any) jsonx.M {
	f := jsonx.M{
		"id":          clean(jsonx.Str(raw, "id"), 40),
		"name":        clean(jsonx.Str(raw, "name"), 80),
		"description": clean(jsonx.Str(raw, "description"), 400),
		"assigneeId":  clean(jsonx.Str(raw, "assigneeId"), 80), // a person, or "" / "unit-manager" = the manager of the unit of whoever fills the form
		"approverId":  clean(jsonx.Str(raw, "approverId"), 80),
	}
	if p := jsonx.Str(raw, "priority"); p == "LOW" || p == "MEDIUM" || p == "HIGH" || p == "URGENT" {
		f["priority"] = p
	} else {
		f["priority"] = "MEDIUM"
	}
	days := int(jsonx.Num(raw["dueDays"]))
	if days < 0 {
		days = 0
	}
	if days > 365 {
		days = 365
	}
	f["dueDays"] = days
	fields := []any{}
	seen := map[string]bool{}
	for _, v := range jsonx.Arr(raw, "fields") {
		m, ok := v.(map[string]any)
		if !ok || len(fields) >= 20 {
			continue
		}
		id, label := clean(jsonx.Str(m, "id"), 40), clean(jsonx.Str(m, "label"), 80)
		if id == "" || label == "" || seen[id] {
			continue
		}
		seen[id] = true
		typ := jsonx.Str(m, "type")
		if typ != "text" && typ != "longtext" && typ != "number" && typ != "date" && typ != "select" {
			typ = "text"
		}
		fd := jsonx.M{"id": id, "label": label, "type": typ, "required": jsonx.Bool(m, "required")}
		if typ == "select" {
			opts := []any{}
			for _, o := range jsonx.Strings(m, "options") {
				if o = clean(o, 60); o != "" && len(opts) < 20 {
					opts = append(opts, o)
				}
			}
			fd["options"] = opts
		}
		fields = append(fields, fd)
	}
	f["fields"] = fields
	return f
}

func taskFormsPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !canSetupTasks(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	items := []any{}
	seen := map[string]bool{}
	for _, v := range jsonx.Arr(body, "forms") {
		m, good := v.(map[string]any)
		if !good || len(items) >= 30 {
			continue
		}
		f := taskFormClean(m)
		if jsonx.Str(f, "id") == "" || jsonx.Str(f, "name") == "" || seen[jsonx.Str(f, "id")] {
			continue
		}
		seen[jsonx.Str(f, "id")] = true
		items = append(items, f)
	}
	_ = saveSettingDoc(r.Context(), "taskForms", jsonx.M{"items": items})
	httpx.JSON(w, http.StatusOK, jsonx.M{"ok": true, "forms": items})
}

func taskFormSubmit(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	ctx := r.Context()
	if !me.CanUseTasks() {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	var form jsonx.M
	for _, v := range jsonx.Arr(settingDoc(ctx, "taskForms"), "items") {
		if m, good := v.(map[string]any); good && jsonx.Str(m, "id") == r.PathValue("id") {
			form = m
		}
	}
	if form == nil {
		httpx.Error(w, http.StatusNotFound, "این فرم پیدا نشد.")
		return
	}
	answers := jsonx.Sub(body, "answers")
	var lines []string
	out := []any{}
	for _, v := range jsonx.Arr(form, "fields") {
		f, _ := v.(map[string]any)
		id, label := jsonx.Str(f, "id"), jsonx.Str(f, "label")
		val := clean(jsonx.Str(answers, id), 2000)
		if jsonx.Bool(f, "required") && val == "" {
			httpx.Error(w, http.StatusBadRequest, "«"+label+"» را پر کنید.")
			return
		}
		if val == "" {
			continue
		}
		if jsonx.Str(f, "type") == "select" && !jsonx.Contains(jsonx.Strings(f, "options"), val) {
			httpx.Error(w, http.StatusBadRequest, "گزینهٔ «"+label+"» معتبر نیست.")
			return
		}
		lines = append(lines, label+": "+val)
		out = append(out, jsonx.M{"label": label, "value": val})
	}
	assignee := jsonx.Str(form, "assigneeId")
	if assignee == "" || assignee == "unit-manager" {
		assignee = unitManagerOf(ctx, me.ID())
	}
	if assignee == "" { // a person without a unit manager: the request goes to the first administrator
		_ = store.Pool.QueryRow(ctx, `SELECT id FROM users WHERE data->>'role' = 'SUPER_ADMIN' AND COALESCE(data->>'isActive','true') <> 'false' ORDER BY id LIMIT 1`).Scan(&assignee)
	}
	if assignee == "" {
		httpx.Error(w, http.StatusConflict, "برای این فرم مسئولی تعیین نشده است؛ به مدیر بگویید.")
		return
	}
	if off := inactiveAmong(ctx, []string{assignee}); len(off) > 0 {
		httpx.Error(w, http.StatusConflict, "مسئول این فرم غیرفعال شده است؛ به مدیر بگویید.")
		return
	}
	id := "task-" + randomHex(6)
	now := nowISO()
	doc := jsonx.M{
		"id": id, "title": jsonx.Str(form, "name") + " — " + me.Name(), "description": strings.Join(lines, "\n"),
		"status": "TODO", "priority": jsonx.Str(form, "priority"), "creatorId": me.ID(), "creatorName": me.Name(),
		"assigneeIds": []any{assignee}, "checklist": []any{}, "comments": []any{}, "createdAt": now, "updatedAt": now,
		"form":    jsonx.M{"id": jsonx.Str(form, "id"), "name": jsonx.Str(form, "name"), "answers": out},
		"history": []any{historyEntry(me, "ساخته شد از فرم «"+jsonx.Str(form, "name")+"»")},
		"tags":    []any{"درخواست"},
	}
	if days := int(jsonx.Num(form["dueDays"])); days > 0 {
		doc["dueDate"] = time.Now().AddDate(0, 0, days).Format("2006-01-02")
	}
	if ap := jsonx.Str(form, "approverId"); ap != "" && ap != me.ID() {
		doc["approverId"] = ap
	}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO tasks (id, creator_id, assignee_ids, data) VALUES ($1, $2, $3, $4::jsonb)`, id, me.ID(), []string{assignee}, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	notify.Notify(ctx, []string{assignee}, notify.Note{Kind: "task", Label: "وظیفه جدید", Title: "درخواست تازه: " + jsonx.Str(form, "name"), Body: "از " + me.Name(), Ref: ref("task", id)}, me.ID())
	httpx.JSON(w, http.StatusOK, jsonx.M{"ok": true, "id": id})
}

// ---------------- tasks made by the system ----------------

var autoEvents = []string{"warranty.new", "deal.stage", "proforma.issue"}

func taskAutoGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !canSetupTasks(me) {
		httpx.Forbidden(w)
		return
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"events": jsonx.Sub(settingDoc(r.Context(), "taskAuto"), "events")})
}

func taskAutoPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !canSetupTasks(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	events := jsonx.M{}
	for _, ev := range autoEvents {
		c := jsonx.Sub(jsonx.Sub(body, "events"), ev)
		days := int(jsonx.Num(c["dueDays"]))
		if days < 0 {
			days = 0
		}
		if days > 365 {
			days = 365
		}
		events[ev] = jsonx.M{"on": jsonx.Bool(c, "on"), "assigneeId": clean(jsonx.Str(c, "assigneeId"), 80), "dueDays": days}
	}
	_ = saveSettingDoc(r.Context(), "taskAuto", jsonx.M{"events": events})
	httpx.JSON(w, http.StatusOK, jsonx.M{"ok": true, "events": events})
}

type autoTaskIn struct {
	Event        string // warranty.new | deal.stage | proforma.issue
	Key          string // the same event for the same thing is made once
	Actor        auth.User
	Owner        string // who gets it when the console names nobody
	Title, Body  string
	CustomerID   string
	CustomerName string
	SourceKind   string
	SourceID     string
}

// autoTask makes a task for an event of another menu when the administrator switched that event on (menu «تنظیمات وظایف»). It never fails the caller.
func autoTask(ctx context.Context, in autoTaskIn) {
	conf := jsonx.Sub(jsonx.Sub(settingDoc(ctx, "taskAuto"), "events"), in.Event)
	if !jsonx.Bool(conf, "on") {
		return
	}
	assignee := jsonx.Str(conf, "assigneeId")
	if assignee == "" {
		assignee = in.Owner
	}
	if assignee == "" || len(inactiveAmong(ctx, []string{assignee})) > 0 {
		return
	}
	key := in.Event + ":" + in.Key
	var exists bool
	if store.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM tasks WHERE data->>'autoKey' = $1)`, key).Scan(&exists) == nil && exists {
		return
	}
	id := "task-" + randomHex(6)
	now := nowISO()
	creator, creatorName := in.Actor.ID(), in.Actor.Name()
	if creator == "" {
		creator, creatorName = assignee, "سامانه"
	}
	doc := jsonx.M{
		"id": id, "title": clean(in.Title, 150), "description": clean(in.Body, 2000), "status": "TODO", "priority": "MEDIUM",
		"creatorId": creator, "creatorName": creatorName, "assigneeIds": []any{assignee}, "checklist": []any{}, "comments": []any{},
		"createdAt": now, "updatedAt": now, "autoKey": key,
		"source":  jsonx.M{"kind": in.SourceKind, "id": in.SourceID, "title": clean(in.Title, 150)},
		"history": []any{jsonx.M{"id": "h-" + randomHex(4), "at": now, "userId": "", "userName": "سامانه", "text": "به‌صورت خودکار ساخته شد"}},
	}
	if days := int(jsonx.Num(conf["dueDays"])); days > 0 {
		doc["dueDate"] = time.Now().AddDate(0, 0, days).Format("2006-01-02")
	}
	if in.CustomerID != "" {
		doc["customerId"], doc["customerName"] = clean(in.CustomerID, 80), clean(in.CustomerName, 120)
	}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO tasks (id, creator_id, assignee_ids, data) VALUES ($1, $2, $3, $4::jsonb)`, id, creator, []string{assignee}, jsonx.Encode(doc)); err != nil {
		return
	}
	notify.Notify(ctx, []string{assignee}, notify.Note{Kind: "task", Label: "وظیفه جدید", Title: doc["title"].(string), Body: "ساختهٔ خودکار", Ref: ref("task", id)}, creator)
}

// ---------------- prerequisites ----------------

// taskPrereqDone tells the people who wait for a finished task (their tasks list it as a prerequisite).
func taskPrereqDone(ctx context.Context, me auth.User, doneID, doneTitle string) {
	rows, err := store.Pool.Query(ctx, `SELECT id, data->>'title', assignee_ids FROM tasks WHERE data->'dependsOn' ? $1 AND data->>'status' <> 'DONE'`, doneID)
	if err != nil {
		return
	}
	type waiting struct {
		id, title string
		who       []string
	}
	var list []waiting
	for rows.Next() {
		var x waiting
		if rows.Scan(&x.id, &x.title, &x.who) == nil {
			list = append(list, x)
		}
	}
	rows.Close()
	for _, x := range list {
		notify.Notify(ctx, x.who, notify.Note{Kind: "task", Label: "پیش‌نیاز تمام شد", Title: fmt.Sprintf("پیش‌نیاز «%s» تمام شد", doneTitle), Body: "حالا می‌توانید «" + x.title + "» را شروع کنید.", Ref: ref("task", x.id), Repeat: true}, me.ID())
	}
}
