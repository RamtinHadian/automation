package api

import (
	"net/http"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
)

// What a person keeps for themselves in the task menu: the tasks they marked with a star, and their task templates.
// Templates marked «for everybody» (only an administrator or the CEO may do that) are kept apart and every person sees them.
// Nothing here is part of a task, so saving a task never touches it (settings keys «taskPrefs:<person>» and «taskTemplates»).

func registerTaskPrefs(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/task-prefs", auth.Require(taskPrefsGet))
	mux.HandleFunc("PUT /api/task-prefs", auth.Require(taskPrefsPut))
	mux.HandleFunc("PUT /api/task-columns", auth.Require(taskColumnsPut))
}

func taskPrefsGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !me.CanUseTasks() {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	mine := settingDoc(ctx, "taskPrefs:"+me.ID())
	stars := jsonx.Arr(mine, "stars")
	if stars == nil {
		stars = []any{}
	}
	templates := []any{}
	for _, t := range jsonx.Arr(mine, "templates") {
		templates = append(templates, t)
	}
	for _, t := range jsonx.Arr(settingDoc(ctx, "taskTemplates"), "items") {
		if m, ok := t.(map[string]any); ok && jsonx.Str(m, "ownerId") != me.ID() {
			templates = append(templates, m)
		}
	}
	columns := jsonx.Arr(settingDoc(ctx, "taskColumns"), "items")
	if columns == nil {
		columns = []any{}
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"columns": columns, "stars": stars, "templates": templates, "mayShare": me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters")})
}

// taskTemplateClean keeps only what a template may hold.
func taskTemplateClean(raw map[string]any, owner string) jsonx.M {
	task := jsonx.Sub(raw, "task")
	t := jsonx.M{}
	t["title"] = clean(jsonx.Str(task, "title"), 150)
	t["description"] = clean(jsonx.Str(task, "description"), 4000)
	if p := jsonx.Str(task, "priority"); p == "LOW" || p == "MEDIUM" || p == "HIGH" || p == "URGENT" {
		t["priority"] = p
	}
	var tags []any
	for _, s := range jsonx.Strings(task, "tags") {
		if s = clean(s, 30); s != "" && len(tags) < 12 {
			tags = append(tags, s)
		}
	}
	t["tags"] = tags
	t["project"] = clean(jsonx.Str(task, "project"), 80)
	var items []any
	for _, v := range jsonx.Arr(task, "checklist") {
		text := ""
		switch x := v.(type) {
		case string:
			text = x
		case map[string]any:
			text = jsonx.Str(x, "text")
		}
		if text = clean(text, 200); text != "" && len(items) < 60 {
			items = append(items, text)
		}
	}
	t["checklist"] = items
	var as []any
	for _, id := range jsonx.Strings(task, "assigneeIds") {
		if len(as) < 30 {
			as = append(as, id)
		}
	}
	t["assigneeIds"] = as
	t["approverId"] = clean(jsonx.Str(task, "approverId"), 80)
	if rec, ok := task["recurrence"].(map[string]any); ok {
		probe := jsonx.M{"recurrence": rec, "dueDate": "2000-01-01"}
		if taskSanitize(nil, probe) == "" {
			t["recurrence"] = probe["recurrence"]
		}
	}
	if d := int(jsonx.Num(task["dueInDays"])); d > 0 && d < 1000 {
		t["dueInDays"] = d
	}
	return jsonx.M{"id": clean(jsonx.Str(raw, "id"), 60), "name": clean(jsonx.Str(raw, "name"), 80), "ownerId": owner, "shared": jsonx.Bool(raw, "shared"), "task": t}
}

func taskPrefsPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !me.CanUseTasks() {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	mayShare := me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters")
	var stars []any
	for _, id := range jsonx.Strings(body, "stars") {
		if id != "" && len(stars) < 500 {
			stars = append(stars, id)
		}
	}
	var mineT, sharedT []any
	for _, v := range jsonx.Arr(body, "templates") {
		m, ok := v.(map[string]any)
		if !ok || jsonx.Str(m, "ownerId") != "" && jsonx.Str(m, "ownerId") != me.ID() {
			continue // somebody else's shared template is not changed here
		}
		t := taskTemplateClean(m, me.ID())
		if jsonx.Str(t, "name") == "" || jsonx.Str(t, "id") == "" {
			continue
		}
		if jsonx.Bool(t, "shared") && mayShare {
			sharedT = append(sharedT, t)
		} else {
			t["shared"] = false
			mineT = append(mineT, t)
		}
		if len(mineT) > 100 || len(sharedT) > 100 {
			break
		}
	}
	if err := saveSettingDoc(ctx, "taskPrefs:"+me.ID(), jsonx.M{"stars": stars, "templates": mineT}); err != nil {
		internalError(w)
		return
	}
	// the shared ones: the other people's stay, mine are replaced by what was sent
	keep := []any{}
	for _, t := range jsonx.Arr(settingDoc(ctx, "taskTemplates"), "items") {
		if m, ok := t.(map[string]any); ok && jsonx.Str(m, "ownerId") != me.ID() {
			keep = append(keep, m)
		}
	}
	if err := saveSettingDoc(ctx, "taskTemplates", jsonx.M{"items": append(keep, sharedT...)}); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

// The columns of the task board. Empty list = the four ready-made ones (by status). A column only sorts the cards: moving a card into
// one never finishes the task. Only an administrator or the CEO sets them; they are the same for everybody (settings key «taskColumns»).
func taskColumnsPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !(me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters")) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	items := []any{}
	seen := map[string]bool{}
	for _, v := range jsonx.Arr(body, "columns") {
		m, good := v.(map[string]any)
		if !good || len(items) >= 12 {
			continue
		}
		id, name := clean(jsonx.Str(m, "id"), 40), clean(jsonx.Str(m, "name"), 40)
		if id == "" || name == "" || seen[id] {
			continue
		}
		seen[id] = true
		pct := int(jsonx.Num(m["percent"]))
		if pct < 0 {
			pct = 0
		}
		if pct > 100 {
			pct = 100
		}
		items = append(items, jsonx.M{"id": id, "name": name, "percent": pct, "color": clean(jsonx.Str(m, "color"), 20)})
	}
	saveSettingDoc(r.Context(), "taskColumns", jsonx.M{"items": items})
	httpx.JSON(w, http.StatusOK, jsonx.M{"ok": true, "columns": items})
}
