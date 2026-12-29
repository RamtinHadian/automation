package api

import (
	"context"
	"fmt"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// The rules of a task that only the server may decide (a person's browser sends the whole task, but these parts are never taken from it):
//   - history: every change is written here by the server; nobody can remove or edit an entry;
//   - comments: the old ones stay as they were, a person can only add (a comment cannot be deleted or rewritten);
//   - the final approver: when a task has one, only that person (or the top administrator) can finish it; the others can only send it for approval;
//   - mentions («@»): the mentioned person is told and may open the task;
//   - the reminder of the task and the next turn of a repeating task.

var taskPriorityFA = map[string]string{"LOW": "کم", "MEDIUM": "متوسط", "HIGH": "بالا", "URGENT": "فوری"}

func taskNames(ctx context.Context, ids []string) map[string]string {
	out := map[string]string{}
	if len(ids) == 0 {
		return out
	}
	rows, err := store.Pool.Query(ctx, `SELECT id, COALESCE(data->>'fullName', '') FROM users WHERE id = ANY($1)`, ids)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		if rows.Scan(&id, &name) == nil {
			out[id] = name
		}
	}
	return out
}

func nameList(names map[string]string, ids []string) string {
	var out []string
	for _, id := range ids {
		if n := names[id]; n != "" {
			out = append(out, n)
		}
	}
	return strings.Join(out, "، ")
}

func diffIDs(a, b []string) (added, removed []string) {
	for _, x := range b {
		if !jsonx.Contains(a, x) {
			added = append(added, x)
		}
	}
	for _, x := range a {
		if !jsonx.Contains(b, x) {
			removed = append(removed, x)
		}
	}
	return
}

func whenFA(date, clock string) string {
	if date == "" {
		return "ندارد"
	}
	s := jalaliText(date)
	if clock != "" {
		s += " ساعت " + clock
	}
	return s
}

// taskChangeLines: what changed between two states of a task, in plain Persian (one line per change).
func taskChangeLines(ctx context.Context, before, doc jsonx.M) []string {
	var out []string
	add := func(format string, a ...any) { out = append(out, fmt.Sprintf(format, a...)) }
	if a, b := jsonx.Str(before, "title"), jsonx.Str(doc, "title"); a != b {
		add("عنوان از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := jsonx.Str(before, "status"), jsonx.Str(doc, "status"); a != b {
		add("وضعیت از «%s» به «%s» تغییر کرد", statusFA[a], statusFA[b])
	}
	if a, b := jsonx.Str(before, "priority"), jsonx.Str(doc, "priority"); a != b {
		add("اولویت از «%s» به «%s» تغییر کرد", taskPriorityFA[a], taskPriorityFA[b])
	}
	if a, b := whenFA(jsonx.Str(before, "dueDate"), jsonx.Str(before, "dueTime")), whenFA(jsonx.Str(doc, "dueDate"), jsonx.Str(doc, "dueTime")); a != b {
		add("مهلت انجام از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := whenFA(jsonx.Str(before, "startDate"), jsonx.Str(before, "startTime")), whenFA(jsonx.Str(doc, "startDate"), jsonx.Str(doc, "startTime")); a != b {
		add("زمان شروع از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := whenFA(jsonx.Str(before, "remindDate"), jsonx.Str(before, "remindTime")), whenFA(jsonx.Str(doc, "remindDate"), jsonx.Str(doc, "remindTime")); a != b {
		add("زمان یادآوری از «%s» به «%s» تغییر کرد", a, b)
	}
	oldAs, newAs := jsonx.Strings(before, "assigneeIds"), jsonx.Strings(doc, "assigneeIds")
	if added, removed := diffIDs(oldAs, newAs); len(added)+len(removed) > 0 {
		all := append(append([]string{}, added...), removed...)
		all = append(all, jsonx.Str(before, "approverId"), jsonx.Str(doc, "approverId"))
		names := taskNames(ctx, all)
		if len(added) > 0 {
			add("مسئول اضافه شد: %s", nameList(names, added))
		}
		if len(removed) > 0 {
			add("مسئول برداشته شد: %s", nameList(names, removed))
		}
	}
	if a, b := jsonx.Str(before, "approverId"), jsonx.Str(doc, "approverId"); a != b {
		names := taskNames(ctx, []string{a, b})
		switch {
		case b == "":
			add("تأییدکنندهٔ نهایی برداشته شد (%s)", names[a])
		case a == "":
			add("تأییدکنندهٔ نهایی: %s", names[b])
		default:
			add("تأییدکنندهٔ نهایی از «%s» به «%s» تغییر کرد", names[a], names[b])
		}
	}
	if a, b := jsonx.Str(before, "project"), jsonx.Str(doc, "project"); a != b {
		add("دسته یا پروژه از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := jsonx.Str(before, "customerName"), jsonx.Str(doc, "customerName"); a != b {
		add("مشتری مرتبط از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := strings.Join(jsonx.Strings(before, "tags"), "، "), strings.Join(jsonx.Strings(doc, "tags"), "، "); a != b {
		add("برچسب‌ها از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := recurrenceText(jsonx.Sub(before, "recurrence")), recurrenceText(jsonx.Sub(doc, "recurrence")); a != b {
		add("تکرار از «%s» به «%s» تغییر کرد", a, b)
	}
	if a, b := len(jsonx.Arr(before, "attachments")), len(jsonx.Arr(doc, "attachments")); a != b {
		if b > a {
			add("%d پیوست اضافه شد", b-a)
		} else {
			add("%d پیوست برداشته شد", a-b)
		}
	}
	// the checklist: items added, removed, ticked, unticked
	oldItems := map[string]jsonx.M{}
	for _, v := range jsonx.Arr(before, "checklist") {
		if m, ok := v.(map[string]any); ok {
			oldItems[jsonx.Str(m, "id")] = m
		}
	}
	seen := map[string]bool{}
	for _, v := range jsonx.Arr(doc, "checklist") {
		m, ok := v.(map[string]any)
		if !ok {
			continue
		}
		id := jsonx.Str(m, "id")
		seen[id] = true
		old, had := oldItems[id]
		switch {
		case !had:
			add("مورد «%s» به چک‌لیست اضافه شد", jsonx.Str(m, "text"))
		case jsonx.Bool(old, "done") != jsonx.Bool(m, "done"):
			if jsonx.Bool(m, "done") {
				add("مورد «%s» انجام شد", jsonx.Str(m, "text"))
			} else {
				add("مورد «%s» دوباره باز شد", jsonx.Str(m, "text"))
			}
		}
	}
	for id, old := range oldItems {
		if !seen[id] {
			add("مورد «%s» از چک‌لیست برداشته شد", jsonx.Str(old, "text"))
		}
	}
	if jsonx.Bool(before, "archived") != jsonx.Bool(doc, "archived") {
		if jsonx.Bool(doc, "archived") {
			add("وظیفه بایگانی شد")
		} else {
			add("وظیفه از بایگانی بیرون آمد")
		}
	}
	return out
}

func historyEntry(me auth.User, text string) jsonx.M {
	return jsonx.M{"id": "h-" + randomHex(4), "at": nowISO(), "userId": me.ID(), "userName": me.Name(), "text": text}
}

// taskSanitize cleans the new fields. A text that is not an answer (bad date, bad time) is dropped; a rule that cannot work is refused (the returned text).
func taskSanitize(ctx context.Context, doc jsonx.M) string {
	for _, k := range []string{"startDate", "dueDate", "remindDate"} {
		if v := jsonx.Str(doc, k); v != "" && !remDate.MatchString(v) {
			delete(doc, k)
		}
	}
	for _, k := range []string{"startTime", "dueTime", "remindTime"} {
		if v := jsonx.Str(doc, k); v != "" && !remClock.MatchString(v) {
			delete(doc, k)
		}
	}
	// a time without its date means nothing
	for _, p := range [][2]string{{"startDate", "startTime"}, {"dueDate", "dueTime"}, {"remindDate", "remindTime"}} {
		if jsonx.Str(doc, p[0]) == "" {
			delete(doc, p[1])
		}
	}
	if s, d := jsonx.Str(doc, "startDate"), jsonx.Str(doc, "dueDate"); s != "" && d != "" && s > d {
		return "تاریخ شروع بعد از مهلت انجام است."
	}
	var tags []any
	have := map[string]bool{}
	for _, t := range jsonx.Strings(doc, "tags") {
		t = clean(t, 30)
		if t != "" && !have[t] && len(tags) < 12 {
			have[t] = true
			tags = append(tags, t)
		}
	}
	if len(tags) > 0 {
		doc["tags"] = tags
	} else {
		delete(doc, "tags")
	}
	for k, n := range map[string]int{"project": 80, "customerId": 80, "customerName": 120, "columnId": 40} {
		if v := clean(jsonx.Str(doc, k), n); v != "" {
			doc[k] = v
		} else {
			delete(doc, k)
		}
	}
	if jsonx.Str(doc, "customerId") == "" {
		delete(doc, "customerName")
	}
	// how far along (0–100) and how much it weighs (1–10, for the progress of a project)
	if v, ok := doc["progress"]; ok && v != nil {
		p := int(jsonx.Num(v))
		if p < 0 {
			p = 0
		}
		if p > 100 {
			p = 100
		}
		doc["progress"] = p
	} else {
		delete(doc, "progress")
	}
	if v, ok := doc["weight"]; ok && v != nil {
		wt := int(jsonx.Num(v))
		if wt < 1 {
			wt = 1
		}
		if wt > 10 {
			wt = 10
		}
		doc["weight"] = wt
	} else {
		delete(doc, "weight")
	}
	// prerequisites: other tasks that must be finished first (never itself)
	var deps []any
	for _, d := range jsonx.Strings(doc, "dependsOn") {
		if d = clean(d, 80); d != "" && d != jsonx.Str(doc, "id") && len(deps) < 10 {
			deps = append(deps, d)
		}
	}
	if len(deps) > 0 {
		doc["dependsOn"] = deps
	} else {
		delete(doc, "dependsOn")
	}
	// where the task came from (a letter, a chat message …): a short note with a way back to it
	if src, ok := doc["source"].(map[string]any); ok {
		kind := jsonx.Str(src, "kind")
		switch kind {
		case "letter", "icorr", "chat", "minutes", "warranty", "deal", "customer":
			doc["source"] = jsonx.M{"kind": kind, "id": clean(jsonx.Str(src, "id"), 80), "title": clean(jsonx.Str(src, "title"), 150)}
		default:
			delete(doc, "source")
		}
	} else {
		delete(doc, "source")
	}
	if a := jsonx.Str(doc, "approverId"); a != "" {
		if len(inactiveAmong(ctx, []string{a})) > 0 {
			return "تأییدکنندهٔ انتخاب‌شده غیرفعال است."
		}
	}
	if rec, ok := doc["recurrence"].(map[string]any); ok {
		out := jsonx.M{}
		freq := jsonx.Str(rec, "freq")
		if freq != "daily" && freq != "weekly" && freq != "monthly" && freq != "yearly" {
			delete(doc, "recurrence")
			return ""
		}
		out["freq"] = freq
		iv := recInt(rec, "interval")
		if iv < 1 {
			iv = 1
		}
		if iv > 99 {
			iv = 99
		}
		out["interval"] = iv
		if freq == "weekly" {
			var ws []any
			for _, v := range jsonx.Arr(rec, "weekdays") {
				if n := int(jsonx.Num(v)); n >= 0 && n <= 6 {
					ws = append(ws, n)
				}
			}
			out["weekdays"] = ws
		}
		if freq == "monthly" {
			if jsonx.Str(rec, "monthMode") == "nth" {
				out["monthMode"] = "nth"
				nth := recInt(rec, "nth")
				if nth != -1 && (nth < 1 || nth > 4) {
					nth = 1
				}
				out["nth"] = nth
				wd := recInt(rec, "nthWeekday")
				if wd < 0 || wd > 6 {
					wd = 0
				}
				out["nthWeekday"] = wd
			} else {
				out["monthMode"] = "day"
				d := recInt(rec, "monthDay")
				if d < 1 || d > 31 {
					d = 0
				}
				out["monthDay"] = d
			}
		}
		switch jsonx.Str(rec, "endType") {
		case "count":
			out["endType"] = "count"
			c := recInt(rec, "count")
			if c < 1 {
				c = 1
			}
			if c > 999 {
				c = 999
			}
			out["count"] = c
		case "until":
			if u := jsonx.Str(rec, "until"); remDate.MatchString(u) {
				out["endType"], out["until"] = "until", u
			} else {
				out["endType"] = "never"
			}
		default:
			out["endType"] = "never"
		}
		if n := recInt(rec, "n"); n > 0 {
			out["n"] = n
		}
		doc["recurrence"] = out
		if jsonx.Str(doc, "dueDate") == "" {
			return "برای وظیفهٔ تکراری، مهلت انجام لازم است."
		}
	} else {
		delete(doc, "recurrence")
	}
	return ""
}

// taskApply runs the rules on the task that is about to be saved. `data` is what the browser sent, `before` the stored task ({} when new),
// `doc` the merged task. It returns a text to refuse the save with, or "".
func taskApply(ctx context.Context, me auth.User, exists bool, before, data, doc jsonx.M) (string, func()) {
	if msg := taskSanitize(ctx, doc); msg != "" {
		return msg, nil
	}

	// ---- the final approver ----
	approver := jsonx.Str(doc, "approverId")
	oldStatus, newStatus := jsonx.Str(before, "status"), jsonx.Str(doc, "status")
	isApprover := approver != "" && me.ID() == approver
	mayDecide := isApprover || me.Role() == "SUPER_ADMIN"
	var extra []string
	var approval any = before["approval"]
	if exists && approver != "" && oldStatus != newStatus {
		switch {
		case newStatus == "DONE" && !mayDecide:
			// the others can only send it for approval
			newStatus = "REVIEW"
			if oldStatus == "REVIEW" {
				newStatus = oldStatus
			}
			doc["status"] = newStatus
			extra = append(extra, "فقط تأییدکننده می‌تواند وظیفه را تمام‌شده کند؛ برای تأیید فرستاده شد")
		case oldStatus == "DONE" && !mayDecide:
			doc["status"] = oldStatus
			newStatus = oldStatus
		case oldStatus == "REVIEW" && (newStatus == "TODO" || newStatus == "IN_PROGRESS") && mayDecide:
			reason := strings.TrimSpace(jsonx.Str(jsonx.Sub(data, "approval"), "reason"))
			if reason == "" {
				return "دلیل برگرداندن وظیفه را بنویسید.", nil
			}
			approval = jsonx.M{"state": "returned", "reason": clean(reason, 500), "at": nowISO(), "byId": me.ID(), "byName": me.Name()}
		}
	}
	switch {
	case newStatus == "DONE" && oldStatus != "DONE" && approver != "" && mayDecide && exists:
		approval = jsonx.M{"state": "approved", "at": nowISO(), "byId": me.ID(), "byName": me.Name()}
	case newStatus == "REVIEW" && oldStatus != "REVIEW":
		approval = nil // a new round of approval
	}
	if approval == nil {
		delete(doc, "approval")
	} else {
		doc["approval"] = approval
	}
	if jsonx.Str(doc, "status") != "DONE" {
		delete(doc, "completedAt")
		delete(doc, "completedById")
		delete(doc, "completedByName")
	} else {
		if jsonx.Str(doc, "completedAt") == "" {
			doc["completedAt"] = nowISO()
		}
		// who finished it (kept from the first time; the «done today» timeline shows it)
		if jsonx.Str(before, "completedById") != "" && jsonx.Str(before, "status") == "DONE" {
			doc["completedById"], doc["completedByName"] = before["completedById"], before["completedByName"]
		} else {
			doc["completedById"], doc["completedByName"] = me.ID(), me.Name()
		}
	}

	// ---- the fields the server keeps for itself ----
	for _, k := range []string{"nextTaskId", "sourceTaskId", "form", "autoKey"} {
		if v, ok := before[k]; ok {
			doc[k] = v
		} else {
			delete(doc, k)
		}
	}
	if rec, ok := doc["recurrence"].(map[string]any); ok {
		n := 1
		if old, had := before["recurrence"].(map[string]any); had && recInt(old, "n") > 0 {
			n = recInt(old, "n")
		}
		rec["n"] = n
	}

	// ---- comments: only additions ----
	oldComments := jsonx.Arr(before, "comments")
	known := map[string]bool{}
	merged := make([]any, 0, len(oldComments))
	for _, c := range oldComments {
		merged = append(merged, c)
		if m, ok := c.(map[string]any); ok {
			known[jsonx.Str(m, "id")] = true
		}
	}
	var mentioned []string
	var newComments []jsonx.M
	for _, c := range jsonx.Arr(doc, "comments") {
		m, ok := c.(map[string]any)
		if !ok || known[jsonx.Str(m, "id")] || strings.TrimSpace(jsonx.Str(m, "text")) == "" && len(jsonx.Arr(m, "attachments")) == 0 {
			continue
		}
		known[jsonx.Str(m, "id")] = true
		nc := jsonx.M{"id": jsonx.Str(m, "id"), "userId": me.ID(), "userName": me.Name(), "text": clean(jsonx.Str(m, "text"), 4000), "createdAt": nowISO()}
		if ats := jsonx.Arr(m, "attachments"); len(ats) > 0 {
			if len(ats) > 10 {
				ats = ats[:10]
			}
			nc["attachments"] = ats
		}
		ids := jsonx.Strings(m, "mentions")
		var keep []any
		for _, id := range ids {
			if id != "" && id != me.ID() && len(keep) < 10 && !jsonx.Contains(mentioned, id) {
				mentioned = append(mentioned, id)
				keep = append(keep, id)
			}
		}
		if len(keep) > 0 {
			nc["mentions"] = keep
		}
		merged = append(merged, nc)
		newComments = append(newComments, nc)
	}
	doc["comments"] = merged
	// a mentioned person is told and may open the task (and write in it)
	watchers := jsonx.Strings(before, "watcherIds")
	var told []string
	for _, id := range mentioned {
		if len(inactiveAmong(ctx, []string{id})) > 0 {
			continue
		}
		told = append(told, id)
		if !jsonx.Contains(watchers, id) {
			watchers = append(watchers, id)
		}
	}
	if len(watchers) > 0 {
		var w []any
		for _, id := range watchers {
			w = append(w, id)
		}
		doc["watcherIds"] = w
	} else {
		delete(doc, "watcherIds")
	}

	// ---- history: the old entries stay, the new ones are written here ----
	hist := append([]any{}, jsonx.Arr(before, "history")...)
	if !exists {
		hist = append(hist, historyEntry(me, "وظیفه ساخته شد"))
		if a := jsonx.Str(doc, "approverId"); a != "" {
			hist = append(hist, historyEntry(me, "تأییدکنندهٔ نهایی: "+taskNames(ctx, []string{a})[a]))
		}
	} else {
		for _, line := range taskChangeLines(ctx, before, doc) {
			hist = append(hist, historyEntry(me, line))
		}
		for _, line := range extra {
			hist = append(hist, historyEntry(me, line))
		}
		if ap := jsonx.Sub(doc, "approval"); jsonx.Str(ap, "state") == "returned" && jsonx.Str(jsonx.Sub(before, "approval"), "at") != jsonx.Str(ap, "at") {
			hist = append(hist, historyEntry(me, "برگردانده شد: "+jsonx.Str(ap, "reason")))
		}
		if ap := jsonx.Sub(doc, "approval"); jsonx.Str(ap, "state") == "approved" && jsonx.Str(jsonx.Sub(before, "approval"), "at") != jsonx.Str(ap, "at") {
			hist = append(hist, historyEntry(me, "تأیید نهایی شد"))
		}
	}
	for _, c := range newComments {
		line := "نظر یا گزارش نوشت"
		if n := len(jsonx.Arr(c, "attachments")); n > 0 {
			line += fmt.Sprintf(" (با %d پیوست)", n)
		}
		hist = append(hist, historyEntry(me, line))
	}
	if len(hist) > 0 {
		doc["history"] = hist
	}

	after := func() {
		id := jsonx.Str(doc, "id")
		title := jsonx.Str(doc, "title")
		for _, c := range newComments {
			var who []string
			for _, v := range jsonx.Arr(c, "mentions") {
				if s, ok := v.(string); ok && jsonx.Contains(told, s) {
					who = append(who, s)
				}
			}
			notify.Notify(ctx, who, notify.Note{Kind: "task", Label: "اشاره به شما", Title: me.Name() + " شما را در وظیفه «" + title + "» نام برد", Body: clean(jsonx.Str(c, "text"), 160), Ref: ref("task", id)}, me.ID())
		}
		if ap := jsonx.Str(doc, "approverId"); ap != "" && ap != me.ID() {
			switch {
			case jsonx.Str(before, "approverId") != ap:
				notify.Notify(ctx, []string{ap}, notify.Note{Kind: "task", Label: "تأییدکننده", Title: "شما تأییدکنندهٔ نهایی یک وظیفه شدید", Body: title, Ref: ref("task", id)}, me.ID())
			case jsonx.Str(doc, "status") == "REVIEW" && oldStatus != "REVIEW":
				notify.Notify(ctx, []string{ap}, notify.Note{Kind: "task", Label: "منتظر تأیید", Title: "وظیفه منتظر تأیید شماست: " + title, Body: "توسط " + me.Name(), Ref: ref("task", id), Repeat: true}, me.ID())
			}
		}
		if apv := jsonx.Sub(doc, "approval"); jsonx.Str(apv, "at") != jsonx.Str(jsonx.Sub(before, "approval"), "at") {
			switch jsonx.Str(apv, "state") {
			case "returned":
				notify.Notify(ctx, jsonx.Strings(doc, "assigneeIds"), notify.Note{Kind: "task", Label: "برگردانده شد", Title: "وظیفه برگردانده شد: " + title, Body: jsonx.Str(apv, "reason"), Ref: ref("task", id), Repeat: true}, me.ID())
			case "approved":
				notify.Notify(ctx, jsonx.Strings(doc, "assigneeIds"), notify.Note{Kind: "task", Label: "تأیید شد", Title: "وظیفه تأیید نهایی شد: " + title, Body: "توسط " + me.Name(), Ref: ref("task", id)}, me.ID())
			}
		}
		taskAfterSave(ctx, me, exists, before, doc)
	}
	return "", after
}

// taskAfterSave: what must follow a saved task: the personal reminder of each person responsible, and the next turn of a repeating task.
func taskAfterSave(ctx context.Context, me auth.User, exists bool, before, doc jsonx.M) {
	id := jsonx.Str(doc, "id")
	// the reminder: made again only when the time (or the people) changed, so a reminder that was already seen is not brought back by every save
	changed := !exists || jsonx.Str(before, "remindDate") != jsonx.Str(doc, "remindDate") || jsonx.Str(before, "remindTime") != jsonx.Str(doc, "remindTime") ||
		strings.Join(jsonx.Strings(before, "assigneeIds"), ",") != strings.Join(jsonx.Strings(doc, "assigneeIds"), ",") || jsonx.Str(before, "title") != jsonx.Str(doc, "title")
	finished := jsonx.Str(doc, "status") == "DONE"
	rd := jsonx.Str(doc, "remindDate")
	if finished || rd == "" {
		_, _ = store.Pool.Exec(ctx, `DELETE FROM reminders WHERE id LIKE $1 AND status = 'pending'`, "rmtk-"+id+"-%")
	} else if changed {
		_, _ = store.Pool.Exec(ctx, `DELETE FROM reminders WHERE id LIKE $1 AND status = 'pending'`, "rmtk-"+id+"-%")
		clock := jsonx.Str(doc, "remindTime")
		if clock == "" {
			clock = "09:00"
		}
		if t, err := time.ParseInLocation("2006-01-02 15:04", rd+" "+clock, remTehran); err == nil && t.After(time.Now()) {
			for _, u := range jsonx.Strings(doc, "assigneeIds") {
				_, _ = store.Pool.Exec(ctx, `INSERT INTO reminders (id, user_id, title, note, due_at, repeat) VALUES ($1, $2, $3, $4, $5, 'none')
					ON CONFLICT (id) DO UPDATE SET title = $3, note = $4, due_at = $5, status = 'pending', fired_at = NULL, done_at = NULL`,
					"rmtk-"+id+"-"+u, u, clean("وظیفه: "+jsonx.Str(doc, "title"), 120), "یادآوری وظیفه — در منوی وظایف آن را باز کنید.", t.UTC())
			}
		}
	}

	// the next turn of a repeating task is made when this one is finished
	if finished && jsonx.Str(before, "status") != "DONE" && exists {
		taskSpawnNext(ctx, me, doc)
		taskPrereqDone(ctx, me, id, jsonx.Str(doc, "title"))
	}
}

func taskSpawnNext(ctx context.Context, me auth.User, doc jsonx.M) {
	rec := jsonx.Sub(doc, "recurrence")
	if jsonx.Str(rec, "freq") == "" || jsonx.Str(doc, "nextTaskId") != "" {
		return
	}
	due, ok := parseISO(jsonx.Str(doc, "dueDate"))
	if !ok {
		return
	}
	today, _ := parseISO(time.Now().In(remTehran).Format("2006-01-02"))
	next, ok := recurrenceAfterDone(rec, due, today)
	if !ok {
		return
	}
	nd := jsonx.Copy(doc)
	for _, k := range []string{"completedAt", "archived", "approval", "history", "comments", "attachments", "watcherIds", "nextTaskId", "bookmarkedBy", "completedById", "completedByName"} {
		delete(nd, k)
	}
	newID := "task-" + randomHex(6)
	now := nowISO()
	nd["id"], nd["status"], nd["createdAt"], nd["updatedAt"], nd["sourceTaskId"] = newID, "TODO", now, now, jsonx.Str(doc, "id")
	nd["dueDate"] = isoOf(next)
	for _, k := range []string{"startDate", "remindDate"} {
		if d, good := parseISO(jsonx.Str(doc, k)); good {
			nd[k] = isoOf(next.AddDate(0, 0, int(d.Sub(due).Hours()/24)))
		}
	}
	items := []any{}
	for _, v := range jsonx.Arr(doc, "checklist") {
		if m, good := v.(map[string]any); good {
			c := jsonx.Copy(m)
			c["done"] = false
			items = append(items, c)
		}
	}
	nd["checklist"] = items
	nd["comments"] = []any{}
	rec2 := jsonx.Copy(rec)
	n := recInt(rec, "n")
	if n < 1 {
		n = 1
	}
	rec2["n"] = n + 1
	nd["recurrence"] = rec2
	nd["history"] = []any{historyEntry(me, fmt.Sprintf("به‌صورت تکراری ساخته شد (نوبت %d، پس از تمام‌شدن نوبت پیش)", n+1))}
	assignees := jsonx.Strings(nd, "assigneeIds")
	if _, err := store.Pool.Exec(ctx, `INSERT INTO tasks (id, creator_id, assignee_ids, data) VALUES ($1, $2, $3, $4::jsonb)`, newID, jsonx.Str(nd, "creatorId"), assignees, jsonx.Encode(nd)); err != nil {
		return
	}
	_, _ = store.Pool.Exec(ctx, `UPDATE tasks SET data = jsonb_set(data, '{nextTaskId}', to_jsonb($2::text)) WHERE id = $1`, jsonx.Str(doc, "id"), newID)
	notify.Notify(ctx, assignees, notify.Note{Kind: "task", Label: "وظیفهٔ تکراری", Title: "نوبت تازهٔ وظیفهٔ تکراری", Body: jsonx.Str(nd, "title") + " — مهلت " + jalaliText(isoOf(next)), Ref: ref("task", newID)}, me.ID())
	taskAfterSave(ctx, me, false, jsonx.M{}, nd)
}
