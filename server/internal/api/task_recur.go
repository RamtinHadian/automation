package api

import (
	"strconv"
	"time"

	"automation/server/internal/jsonx"
)

// Repeating tasks. The calendar of the people who use Hoormand is the Persian one, so «monthly» means a Persian month, «yearly» the same Persian
// month and day, and the week starts on Saturday. The next task is made when the current one is finished (see taskSpawnNext).

// jalaliMonthLen: 31 for the first six months, 30 for the next five, and 29 or 30 for Esfand.
func jalaliMonthLen(jy, jm int) int {
	switch {
	case jm <= 6:
		return 31
	case jm <= 11:
		return 30
	}
	gy, gm, gd := jalaliToGregorian(jy, 12, 30)
	if y, m, d := gregorianToJalali(gy, gm, gd); y == jy && m == 12 && d == 30 {
		return 30
	}
	return 29
}

// recInt reads a number of the rule (a number made in Go code or one read from the stored JSON).
func recInt(rec jsonx.M, key string) int { return int(jsonx.Num(rec[key])) }

func parseISO(s string) (time.Time, bool) {
	t, err := time.Parse("2006-01-02", s)
	return t, err == nil
}

func isoOf(t time.Time) string { return t.Format("2006-01-02") }

// satIndex: Saturday = 0 … Friday = 6 (the Persian week).
func satIndex(t time.Time) int { return (int(t.Weekday()) + 1) % 7 }

func jalaliDate(jy, jm, jd int) time.Time {
	gy, gm, gd := jalaliToGregorian(jy, jm, jd)
	return time.Date(gy, time.Month(gm), gd, 0, 0, 0, 0, time.UTC)
}

func jalaliOf(t time.Time) (int, int, int) {
	return gregorianToJalali(t.Year(), int(t.Month()), t.Day())
}

// nthWeekdayOfMonth: the n-th (1..4) or the last (-1) given weekday (Saturday = 0) of a Persian month.
func nthWeekdayOfMonth(jy, jm, nth, wd int) time.Time {
	n := jalaliMonthLen(jy, jm)
	if nth == -1 {
		for d := n; d >= 1; d-- {
			if t := jalaliDate(jy, jm, d); satIndex(t) == wd {
				return t
			}
		}
	}
	seen := 0
	for d := 1; d <= n; d++ {
		if t := jalaliDate(jy, jm, d); satIndex(t) == wd {
			seen++
			if seen == nth {
				return t
			}
		}
	}
	return jalaliDate(jy, jm, n) // a month that has no 5th such day: the last day of it (never reached for nth 1..4)
}

// recurrenceNext: the first date after `base` that the rule gives (ok = false when the rule is not usable).
func recurrenceNext(rec jsonx.M, base time.Time) (time.Time, bool) {
	interval := recInt(rec, "interval")
	if interval < 1 {
		interval = 1
	}
	switch jsonx.Str(rec, "freq") {
	case "daily":
		return base.AddDate(0, 0, interval), true
	case "weekly":
		want := map[int]bool{}
		for _, v := range jsonx.Arr(rec, "weekdays") {
			if n := int(jsonx.Num(v)); n >= 0 && n <= 6 {
				want[n] = true
			}
		}
		if len(want) == 0 {
			want[satIndex(base)] = true
		}
		weekStart := base.AddDate(0, 0, -satIndex(base))
		for i := 1; i <= 7*interval*2+7; i++ {
			d := base.AddDate(0, 0, i)
			week := int(d.Sub(weekStart).Hours()/24) / 7
			if week%interval == 0 && want[satIndex(d)] {
				return d, true
			}
		}
	case "monthly":
		jy, jm, _ := jalaliOf(base)
		for j := 0; j <= 12*interval*2; j += interval {
			y, m := jy, jm+j
			for m > 12 {
				m -= 12
				y++
			}
			var c time.Time
			if jsonx.Str(rec, "monthMode") == "nth" {
				c = nthWeekdayOfMonth(y, m, recInt(rec, "nth"), recInt(rec, "nthWeekday"))
			} else {
				day := recInt(rec, "monthDay")
				if day < 1 {
					_, _, day = jalaliOf(base)
				}
				if l := jalaliMonthLen(y, m); day > l {
					day = l
				}
				c = jalaliDate(y, m, day)
			}
			if c.After(base) {
				return c, true
			}
		}
	case "yearly":
		jy, jm, jd := jalaliOf(base)
		y := jy + interval
		if l := jalaliMonthLen(y, jm); jd > l {
			jd = l
		}
		return jalaliDate(y, jm, jd), true
	}
	return time.Time{}, false
}

// recurrenceAfterDone: the due date of the task that follows a finished one, never earlier than the day after `today`
// (a task finished late does not bring back the days that were missed). `n` is the number of the finished occurrence (1 for the first).
func recurrenceAfterDone(rec jsonx.M, due, today time.Time) (time.Time, bool) {
	n := recInt(rec, "n")
	if n < 1 {
		n = 1
	}
	if jsonx.Str(rec, "endType") == "count" && n >= recInt(rec, "count") {
		return time.Time{}, false
	}
	next, ok := recurrenceNext(rec, due)
	for guard := 0; ok && !next.After(today) && guard < 400; guard++ {
		next, ok = recurrenceNext(rec, next)
	}
	if !ok {
		return time.Time{}, false
	}
	if jsonx.Str(rec, "endType") == "until" {
		if u, good := parseISO(jsonx.Str(rec, "until")); good && next.After(u) {
			return time.Time{}, false
		}
	}
	return next, true
}

// recurrenceText: the rule in words for the history («هر ۲ هفته، شنبه و سه‌شنبه»).
func recurrenceText(rec jsonx.M) string {
	if rec == nil || jsonx.Str(rec, "freq") == "" {
		return "بدون تکرار"
	}
	n := recInt(rec, "interval")
	if n < 1 {
		n = 1
	}
	every := func(unit string) string {
		if n == 1 {
			return "هر " + unit
		}
		return "هر " + strconv.Itoa(n) + " " + unit
	}
	days := []string{"شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"}
	s := ""
	switch jsonx.Str(rec, "freq") {
	case "daily":
		s = every("روز")
	case "weekly":
		s = every("هفته")
		var ws []string
		for _, v := range jsonx.Arr(rec, "weekdays") {
			if k := int(jsonx.Num(v)); k >= 0 && k <= 6 {
				ws = append(ws, days[k])
			}
		}
		if len(ws) > 0 {
			s += "، " + joinFA(ws)
		}
	case "monthly":
		s = every("ماه")
		if jsonx.Str(rec, "monthMode") == "nth" {
			nth := map[int]string{1: "اول", 2: "دوم", 3: "سوم", 4: "چهارم", -1: "آخر"}[recInt(rec, "nth")]
			if k := recInt(rec, "nthWeekday"); k >= 0 && k <= 6 {
				s += "، " + nth + " " + days[k]
			}
		} else if d := recInt(rec, "monthDay"); d > 0 {
			s += "، روز " + strconv.Itoa(d)
		}
	case "yearly":
		s = every("سال")
	}
	switch jsonx.Str(rec, "endType") {
	case "count":
		s += "، " + strconv.Itoa(recInt(rec, "count")) + " بار"
	case "until":
		s += "، تا " + jalaliText(jsonx.Str(rec, "until"))
	}
	return s
}

func joinFA(list []string) string {
	out := ""
	for i, v := range list {
		if i > 0 {
			out += " و "
		}
		out += v
	}
	return out
}
