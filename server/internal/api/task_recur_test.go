package api

import (
	"testing"
	"time"

	"automation/server/internal/jsonx"
)

func TestJalaliRoundTrip(t *testing.T) {
	d := time.Date(1990, 1, 1, 0, 0, 0, 0, time.UTC)
	for ; d.Year() < 2060; d = d.AddDate(0, 0, 1) {
		jy, jm, jd := gregorianToJalali(d.Year(), int(d.Month()), d.Day())
		gy, gm, gd := jalaliToGregorian(jy, jm, jd)
		if gy != d.Year() || gm != int(d.Month()) || gd != d.Day() {
			t.Fatalf("%s -> %d/%d/%d -> %d-%d-%d", isoOf(d), jy, jm, jd, gy, gm, gd)
		}
	}
}

func TestMonthLen(t *testing.T) {
	// 1403 is a leap year (Esfand has 30 days), 1404 is not
	if jalaliMonthLen(1403, 12) != 30 || jalaliMonthLen(1404, 12) != 29 || jalaliMonthLen(1404, 1) != 31 || jalaliMonthLen(1404, 7) != 30 {
		t.Fatal("month lengths are wrong")
	}
}

func mustDate(t *testing.T, s string) time.Time {
	d, ok := parseISO(s)
	if !ok {
		t.Fatal(s)
	}
	return d
}

func TestRecurrenceDailyWeekly(t *testing.T) {
	base := mustDate(t, "2026-12-29") // a Tuesday
	got, _ := recurrenceNext(jsonx.M{"freq": "daily", "interval": 3}, base)
	if isoOf(got) != "2027-01-01" {
		t.Fatal("daily", isoOf(got))
	}
	// every 2 weeks on Saturday and Tuesday; the base is a Tuesday: the next one is the Saturday of the NEXT-next week? no: same week has no later chosen day, so +2 weeks Saturday
	rec := jsonx.M{"freq": "weekly", "interval": 2, "weekdays": []any{0, 3}}
	got, _ = recurrenceNext(rec, base)
	// Persian week: Sat 26 Dec .. Fri 1 Jan; Tuesday is index 3, so Tuesday is the last chosen day of this week; two weeks later the Saturday is 9 Jan 2027
	if isoOf(got) != "2027-01-09" {
		t.Fatal("weekly", isoOf(got))
	}
	// every week on Saturday and Tuesday from Saturday: the Tuesday of the same week
	got, _ = recurrenceNext(jsonx.M{"freq": "weekly", "interval": 1, "weekdays": []any{0, 3}}, mustDate(t, "2026-12-26"))
	if isoOf(got) != "2026-12-29" {
		t.Fatal("weekly same week", isoOf(got))
	}
}

func TestRecurrenceMonthly(t *testing.T) {
	// 10 Dey 1405 = 2026-12-31; day 31 of a 30-day month falls on the last day
	base := jalaliDate(1405, 6, 31) // Shahrivar 31
	got, _ := recurrenceNext(jsonx.M{"freq": "monthly", "interval": 1, "monthMode": "day", "monthDay": 31}, base)
	jy, jm, jd := jalaliOf(got)
	if jy != 1405 || jm != 7 || jd != 30 {
		t.Fatal("monthly day 31", jy, jm, jd)
	}
	// the first Saturday of every month
	got, _ = recurrenceNext(jsonx.M{"freq": "monthly", "interval": 1, "monthMode": "nth", "nth": 1, "nthWeekday": 0}, jalaliDate(1405, 6, 15))
	jy, jm, jd = jalaliOf(got)
	if jm != 7 || satIndex(got) != 0 || jd > 7 || jy != 1405 {
		t.Fatal("first Saturday", jy, jm, jd)
	}
	// the last Friday
	got, _ = recurrenceNext(jsonx.M{"freq": "monthly", "interval": 1, "monthMode": "nth", "nth": -1, "nthWeekday": 6}, jalaliDate(1405, 6, 31))
	jy, jm, jd = jalaliOf(got)
	if jm != 7 || satIndex(got) != 6 || jd < jalaliMonthLen(jy, jm)-6 {
		t.Fatal("last Friday", jy, jm, jd)
	}
}

func TestRecurrenceYearlyAndEnd(t *testing.T) {
	got, _ := recurrenceNext(jsonx.M{"freq": "yearly", "interval": 1}, jalaliDate(1403, 12, 30))
	jy, jm, jd := jalaliOf(got)
	if jy != 1404 || jm != 12 || jd != 29 {
		t.Fatal("yearly leap day", jy, jm, jd)
	}
	today := mustDate(t, "2026-12-29")
	// ends after 3 occurrences: the third one is finished, nothing follows
	if _, ok := recurrenceAfterDone(jsonx.M{"freq": "daily", "interval": 1, "endType": "count", "count": 3, "n": 3}, today, today); ok {
		t.Fatal("must stop after the count")
	}
	if _, ok := recurrenceAfterDone(jsonx.M{"freq": "daily", "interval": 1, "endType": "count", "count": 3, "n": 2}, today, today); !ok {
		t.Fatal("must go on before the count")
	}
	// until a date
	if _, ok := recurrenceAfterDone(jsonx.M{"freq": "daily", "interval": 1, "endType": "until", "until": "2026-12-29"}, today, today); ok {
		t.Fatal("must stop after the date")
	}
	// finished late: the next one is after today, not in the past
	next, ok := recurrenceAfterDone(jsonx.M{"freq": "daily", "interval": 1, "endType": "never"}, mustDate(t, "2026-12-01"), today)
	if !ok || isoOf(next) != "2026-12-30" {
		t.Fatal("late finish", isoOf(next))
	}
}
