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

// Deadlines («سررسیدها» in «یادآور»): things that expire on a day and must be renewed in time: the insurance of a car, a liability insurance, a technical
// inspection, a licence, a lease... The person writes the expiry day and the warnings («۳۰ روز مانده، ۷ روز مانده، روز سررسید» …); each warning is made a
// normal reminder, so the same big alarm window appears on the screen at its time. Changing the day (renewing) rebuilds the warnings.

func dlWarnLabel(n int) string {
	if n <= 0 {
		return "امروز سررسید است"
	}
	return jalaliDigits(n) + " روز تا سررسید مانده"
}

func jalaliDigits(n int) string {
	const fa = "۰۱۲۳۴۵۶۷۸۹"
	s := []rune{}
	if n == 0 {
		return "۰"
	}
	for _, c := range strings.TrimLeft(strings.Repeat("0", 0)+itoa(n), "") {
		s = append(s, []rune(fa)[c-'0'])
	}
	return string(s)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	d := []byte{}
	for n > 0 {
		d = append([]byte{byte('0' + n%10)}, d...)
		n /= 10
	}
	return string(d)
}

func deadlinesList(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	rows, err := store.Pool.Query(r.Context(), `SELECT data FROM reminder_deadlines WHERE user_id = $1 ORDER BY COALESCE(data->>'date', '') ASC LIMIT 500`, me.ID())
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	out := []jsonx.M{}
	for rows.Next() {
		var raw []byte
		if rows.Scan(&raw) == nil {
			out = append(out, jsonx.Decode(raw))
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"deadlines": out})
}

// removePendingReminders deletes the reminders a deadline made earlier (the ones that have not been done)
func removeDeadlineReminders(r *http.Request, userID string, ids []string) {
	for _, id := range ids {
		_, _ = store.Pool.Exec(r.Context(), `DELETE FROM reminders WHERE id = $1 AND user_id = $2 AND status <> 'done'`, id, userID)
	}
}

func deadlinesPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	if id == "" || len(id) > 64 {
		httpx.Error(w, http.StatusBadRequest, "شناسه نادرست است.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	title := strings.TrimSpace(clean(jsonx.Str(body, "title"), 120))
	date := strings.TrimSpace(jsonx.Str(body, "date"))
	clock := strings.TrimSpace(jsonx.Str(body, "time"))
	if !remClock.MatchString(clock) {
		clock = "09:00"
	}
	if title == "" || !remDate.MatchString(date) {
		httpx.Error(w, http.StatusBadRequest, "عنوان و تاریخ سررسید را بنویسید.")
		return
	}
	warn := []int{}
	for _, v := range jsonx.Arr(body, "warnDays") {
		n := int(jsonx.Num(v))
		if n >= 0 && n <= 400 && !func() bool {
			for _, x := range warn {
				if x == n {
					return true
				}
			}
			return false
		}() {
			warn = append(warn, n)
		}
	}
	if len(warn) == 0 {
		warn = []int{0}
	}
	if len(warn) > 12 {
		httpx.Error(w, http.StatusBadRequest, "حداکثر ۱۲ هشدار برای یک سررسید.")
		return
	}
	ctx := r.Context()
	var raw []byte
	var prevIDs []string
	var prevFiles []any
	if store.Pool.QueryRow(ctx, `SELECT data FROM reminder_deadlines WHERE id = $1 AND user_id = $2`, id, me.ID()).Scan(&raw) == nil {
		prevIDs = jsonx.Strings(jsonx.Decode(raw), "reminderIds")
		prevFiles = jsonx.Arr(jsonx.Decode(raw), "files")
	} else {
		var n int
		_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM reminder_deadlines WHERE user_id = $1`, me.ID()).Scan(&n)
		if n >= 300 {
			httpx.Error(w, http.StatusConflict, "حداکثر ۳۰۰ سررسید.")
			return
		}
	}
	removeDeadlineReminders(r, me.ID(), prevIDs)
	day, err := time.ParseInLocation("2006-01-02 15:04", date+" "+clock, remTehran)
	if err != nil {
		httpx.Error(w, http.StatusBadRequest, "تاریخ نادرست است.")
		return
	}
	note := clean(jsonx.Str(body, "note"), 300)
	ids := []string{}
	for _, n := range warn {
		at := day.AddDate(0, 0, -n)
		if !at.After(time.Now()) {
			continue
		}
		rid := "rm-" + randomHex(6)
		if _, err := store.Pool.Exec(ctx, `INSERT INTO reminders (id, user_id, title, note, due_at, repeat) VALUES ($1, $2, $3, $4, $5, 'none')`,
			rid, me.ID(), clean("سررسید: "+title+" — "+dlWarnLabel(n), 120), note, at.UTC()); err == nil {
			ids = append(ids, rid)
		}
	}
	data := jsonx.M{"id": id, "title": title, "category": clean(jsonx.Str(body, "category"), 60), "date": date, "time": clock, "warnDays": warn, "note": note, "reminderIds": ids, "updatedAt": nowISO()}
	if len(prevFiles) > 0 {
		data["files"] = prevFiles // the attached scans stay when the dates are changed or renewed
	}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO reminder_deadlines (id, user_id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO UPDATE SET data = $3::jsonb`, id, me.ID(), jsonx.Encode(data)); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, data)
}

func deadlinesDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM reminder_deadlines WHERE id = $1 AND user_id = $2`, id, me.ID()).Scan(&raw) != nil {
		httpx.OK(w)
		return
	}
	removeDeadlineReminders(r, me.ID(), jsonx.Strings(jsonx.Decode(raw), "reminderIds"))
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM deadline_files WHERE deadline_id = $1 AND user_id = $2`, id, me.ID())
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM reminder_deadlines WHERE id = $1 AND user_id = $2`, id, me.ID())
	httpx.OK(w)
}
