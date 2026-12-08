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

// The payments of a contract («پرداخت»): cash or by instalments. The writer / the secretariat fills the schedule (title, amount, date of each payment) while the
// contract is open. The moment the contract is registered (عقد شد), every payment becomes a reminder of kind «payment» (shown in «یادآور» as a financial payment)
// for the contract's owner, its writer and the one who registered it; on the day it reminds them. Payments added later land in the reminders at once, a payment
// marked paid closes its reminders, and a terminated contract drops what is still waiting.

// cleanPayment keeps only what the schedule may hold
func cleanPayment(v jsonx.M) jsonx.M {
	out := jsonx.M{"mode": "", "note": clean(jsonx.Str(v, "note"), 300), "items": []any{}}
	if t := payClock(jsonx.Str(v, "time")); t != "" {
		out["time"] = t
	}
	if m := jsonx.Str(v, "mode"); m == "CASH" || m == "INSTALLMENT" {
		out["mode"] = m
	}
	items := []any{}
	for _, x := range jsonx.Arr(v, "items") {
		it, ok := x.(map[string]any)
		if !ok || len(items) >= 60 {
			continue
		}
		amount := int64(jsonx.Num(it["amount"]))
		date := jsonx.Str(it, "date")
		if len(date) > 10 {
			date = date[:10]
		}
		if !remDate.MatchString(date) || amount <= 0 {
			continue
		}
		id := clean(jsonx.Str(it, "id"), 24)
		if id == "" {
			id = "pm-" + randomHex(4)
		}
		item := map[string]any{"id": id, "title": clean(jsonx.Str(it, "title"), 100), "amount": amount, "date": date}
		if t := payClock(jsonx.Str(it, "time")); t != "" {
			item["time"] = t
		}
		if jsonx.Bool(it, "paid") {
			item["paid"] = true
			item["paidAt"] = jsonx.Str(it, "paidAt")
		}
		items = append(items, item)
	}
	out["items"] = items
	return out
}

// payClock: "9:5" / "09:30" → "HH:MM" (empty when it is not a clock time)
func payClock(s string) string {
	s = strings.TrimSpace(s)
	if !remClock.MatchString(s) {
		return ""
	}
	if len(s) == 4 {
		s = "0" + s
	}
	return s
}

func contractPayRef(id, itemID string) string { return "contract:" + id + ":" + itemID }

func contractPayPeople(ctx context.Context, data jsonx.M) []string {
	out := []string{}
	for _, u := range []string{jsonx.Str(data, "ownerId"), jsonx.Str(data, "authorId"), jsonx.Str(data, "registeredById")} {
		if u != "" && !jsonx.Contains(out, u) && !contractPersonGone(ctx, u) {
			out = append(out, u)
		}
	}
	return out
}

// contractPaymentReminders makes the reminders of the payments that have none yet (so it is safe to call again). Returns how many were made.
func contractPaymentReminders(ctx context.Context, id string, data jsonx.M) int {
	pay := jsonx.Sub(data, "payment")
	items := jsonx.Arr(pay, "items")
	people := contractPayPeople(ctx, data)
	title := clean(jsonx.Str(data, "title"), 60)
	unit := "تومان"
	if jsonx.Str(mainSettings(ctx), "currencyUnit") == "RIAL" {
		unit = "ریال"
	}
	made := 0
	for i, x := range items {
		it, _ := x.(map[string]any)
		if it == nil || jsonx.Bool(it, "paid") {
			continue
		}
		ref := contractPayRef(id, jsonx.Str(it, "id"))
		at := payClock(jsonx.Str(it, "time"))
		if at == "" {
			at = payClock(jsonx.Str(pay, "time"))
		}
		if at == "" {
			at = "09:00"
		}
		day, err := time.ParseInLocation("2006-01-02 15:04", jsonx.Str(it, "date")+" "+at, remTehran)
		if err != nil {
			continue
		}
		if day.Before(time.Now()) {
			day = time.Now().Add(time.Minute) // a date that has passed: it reminds at once
		}
		what := jsonx.Str(it, "title")
		if what == "" {
			what = fmt.Sprintf("قسط %d از %d", i+1, len(items))
		}
		note := fmt.Sprintf("قرارداد «%s»%s — طرف قرارداد: %s — مبلغ: %s %s — سررسید: %s", clean(jsonx.Str(data, "title"), 80), func() string {
			if n := jsonx.Str(data, "number"); n != "" {
				return " (" + n + ")"
			}
			return ""
		}(), clean(jsonx.Str(data, "partyName"), 80), groupInt(int64(jsonx.Num(it["amount"]))), unit, jsonx.Str(it, "date"))
		for _, u := range people {
			var have int
			_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM reminders WHERE user_id = $1 AND ref = $2`, u, ref).Scan(&have)
			if have > 0 {
				continue
			}
			if _, err := store.Pool.Exec(ctx, `INSERT INTO reminders (id, user_id, title, note, due_at, repeat, kind, ref) VALUES ($1, $2, $3, $4, $5, 'none', 'payment', $6)`,
				"rm-"+randomHex(6), u, clean("پرداخت: "+what+" — "+title, 120), clean(note, 1000), day.UTC(), ref); err == nil {
				made++
			}
		}
	}
	return made
}

func groupInt(n int64) string {
	s := fmt.Sprintf("%d", n)
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(c)
	}
	return b.String()
}

// contractPaymentsDrop closes the reminders of a payment (itemID) or of the whole contract (itemID = "")
func contractPaymentsDrop(ctx context.Context, id, itemID string) {
	if itemID == "" {
		_, _ = store.Pool.Exec(ctx, `DELETE FROM reminders WHERE kind = 'payment' AND ref LIKE $1 AND status <> 'done'`, "contract:"+id+":%")
		return
	}
	_, _ = store.Pool.Exec(ctx, `DELETE FROM reminders WHERE kind = 'payment' AND ref = $1 AND status <> 'done'`, contractPayRef(id, itemID))
}

// POST /api/contracts/{id}/payments {action: "add" | "paid" | "unpaid" | "remove", itemId, item: {title, amount, date}}: the schedule of a registered contract
func contractsPayments(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	tx, data, author, ok := lockContract(ctx, w, id)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	st := jsonx.Str(data, "status")
	if !contractRegistered(st) || st == "TERMINATED" {
		httpx.Error(w, http.StatusConflict, "پرداخت‌ها فقط برای قرارداد ثبت‌شدهٔ فعال تغییر می‌کند.")
		return
	}
	if author != me.ID() && jsonx.Str(data, "ownerId") != me.ID() && !contractsSecretariat(me) {
		httpx.Forbidden(w)
		return
	}
	pay := cleanPayment(jsonx.Sub(data, "payment"))
	items := jsonx.Arr(pay, "items")
	itemID := clean(jsonx.Str(body, "itemId"), 24)
	idx := -1
	for i, x := range items {
		if m, ok := x.(map[string]any); ok && jsonx.Str(m, "id") == itemID {
			idx = i
		}
	}
	switch jsonx.Str(body, "action") {
	case "add":
		clean1 := cleanPayment(jsonx.M{"mode": jsonx.Str(pay, "mode"), "time": jsonx.Str(pay, "time"), "items": []any{jsonx.Sub(body, "item")}})
		add := jsonx.Arr(clean1, "items")
		if len(add) == 0 {
			httpx.Error(w, http.StatusBadRequest, "مبلغ و تاریخ پرداخت را درست بنویسید.")
			return
		}
		if len(items) >= 60 {
			httpx.Error(w, http.StatusBadRequest, "تعداد پرداخت‌ها به سقف رسیده است.")
			return
		}
		items = append(items, add[0])
		addContractHistory(data, me, "payment:added", clean(jsonx.Str(add[0].(map[string]any), "title"), 60))
	case "paid", "unpaid":
		if idx < 0 {
			httpx.Error(w, http.StatusNotFound, "این پرداخت پیدا نشد.")
			return
		}
		m := items[idx].(map[string]any)
		if jsonx.Str(body, "action") == "paid" {
			m["paid"] = true
			m["paidAt"] = nowISO()
		} else {
			delete(m, "paid")
			delete(m, "paidAt")
		}
		addContractHistory(data, me, "payment:"+jsonx.Str(body, "action"), clean(jsonx.Str(m, "title"), 60))
	case "remove":
		if idx < 0 {
			httpx.Error(w, http.StatusNotFound, "این پرداخت پیدا نشد.")
			return
		}
		items = append(items[:idx], items[idx+1:]...)
		addContractHistory(data, me, "payment:removed", "")
	default:
		httpx.Error(w, http.StatusBadRequest, "درخواست نادرست است.")
		return
	}
	pay["items"] = items
	data["payment"] = pay
	if !saveLocked(ctx, w, tx, id, data) {
		return
	}
	switch jsonx.Str(body, "action") {
	case "paid", "remove":
		contractPaymentsDrop(ctx, id, itemID)
	}
	contractPaymentReminders(ctx, id, data) // a new or re-opened payment gets its reminders (the others already have)
	httpx.OK(w)
}

// contractPaymentsRegistered is called when a contract has just been registered: the schedule becomes reminders and the people are told
func contractPaymentsRegistered(ctx context.Context, id string, data jsonx.M, me auth.User) {
	n := contractPaymentReminders(ctx, id, data)
	if n > 0 {
		to := contractPayPeople(ctx, data)
		notify.Notify(ctx, to, notify.Note{Kind: "file", Label: "قرارداد", Title: "پرداخت‌های قرارداد «" + clean(jsonx.Str(data, "title"), 60) + "» در یادآور ثبت شد", Body: "در سررسید هر پرداخت به شما یادآوری می‌شود.", Ref: contractRef(id)}, me.ID())
	}
}
