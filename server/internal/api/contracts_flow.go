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

	"github.com/jackc/pgx/v5"
)

// The circulation («گردش») of a contract: the steps (a title and a person each, e.g. legal, finance, the managing director) are defined in the console
// («تنظیمات ← قراردادها»). When the writer sends a contract round, the steps are copied into it and it goes to the first person; each one approves
// (it moves on to the next) or returns it with a reason (it goes back to the writer as a draft). After the last approval it waits for the secretariat.
// While it circulates the text is locked. Anybody who takes part may leave a COMMENT (optionally on a quoted part of the text); comments can be neither
// changed nor removed, and a contract with comments is never deleted.

func contractFlowSteps(ctx context.Context) []jsonx.M {
	cfg := jsonx.Sub(mainSettings(ctx), "contractsConfig")
	out := []jsonx.M{}
	for _, v := range jsonx.Arr(cfg, "flow") {
		m, ok := v.(map[string]any)
		if !ok {
			continue
		}
		if pid := strings.TrimSpace(jsonx.Str(m, "personId")); pid != "" {
			out = append(out, jsonx.M{"title": clean(jsonx.Str(m, "title"), 80), "personId": pid})
		}
	}
	return out
}

// lockContract reads one contract inside a transaction (the row is locked until commit)
func lockContract(ctx context.Context, w http.ResponseWriter, id string) (pgx.Tx, jsonx.M, string, bool) {
	tx, err := store.Pool.Begin(ctx)
	if err != nil {
		internalError(w)
		return nil, nil, "", false
	}
	var raw []byte
	var author string
	if tx.QueryRow(ctx, `SELECT author_id, data FROM contracts WHERE id = $1 FOR UPDATE`, id).Scan(&author, &raw) != nil {
		tx.Rollback(ctx)
		httpx.Error(w, http.StatusNotFound, "قرارداد پیدا نشد.")
		return nil, nil, "", false
	}
	return tx, jsonx.Decode(raw), author, true
}

func saveLocked(ctx context.Context, w http.ResponseWriter, tx pgx.Tx, id string, data jsonx.M) bool {
	if _, err := tx.Exec(ctx, `UPDATE contracts SET data = $2::jsonb, updated_at = now() WHERE id = $1`, id, jsonx.Encode(data)); err != nil {
		tx.Rollback(ctx)
		internalError(w)
		return false
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w)
		return false
	}
	return true
}

func contractRef(id string) jsonx.M { return jsonx.M{"type": "contract", "id": id} }

func contractNote(ctx context.Context, to []string, me auth.User, id string, data jsonx.M, title string) {
	out := []string{}
	for _, u := range to {
		if u != "" && u != me.ID() && !jsonx.Contains(out, u) {
			out = append(out, u)
		}
	}
	if len(out) > 0 {
		notify.Notify(ctx, out, notify.Note{Kind: "file", Label: "قرارداد", Title: title, Body: "قرارداد: " + clean(jsonx.Str(data, "title"), 100), Ref: contractRef(id)}, me.ID())
	}
}

// POST /api/contracts/{id}/circulate: the writer (or the secretariat) sends a draft round the defined steps
func contractsCirculate(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	defs := contractFlowSteps(ctx)
	if len(defs) == 0 {
		httpx.Error(w, http.StatusBadRequest, "گردش قرارداد هنوز تعریف نشده است. مدیر سیستم در تنظیمات، بخش «قراردادها»، مراحل گردش را تعیین کند.")
		return
	}
	pids := []string{}
	for _, d := range defs {
		pids = append(pids, jsonx.Str(d, "personId"))
	}
	if bad := inactiveAmong(ctx, pids); len(bad) > 0 {
		httpx.Error(w, http.StatusBadRequest, "یکی از افراد گردش دیگر فعال نیست؛ مدیر سیستم گردش را در تنظیمات اصلاح کند.")
		return
	}
	tx, data, author, ok := lockContract(ctx, w, id)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	if author != me.ID() && !contractsSecretariat(me) {
		httpx.Forbidden(w)
		return
	}
	if jsonx.Str(data, "status") != "DRAFT" {
		httpx.Error(w, http.StatusConflict, "فقط پیش‌نویس را می‌شود به گردش داد.")
		return
	}
	if strings.TrimSpace(jsonx.Str(data, "partyName")) == "" || len([]rune(strings.TrimSpace(jsonx.Str(data, "body")))) < 20 {
		httpx.Error(w, http.StatusBadRequest, "برای گردش، نام طرف قرارداد و متن قرارداد را بنویسید و ذخیره کنید.")
		return
	}
	steps := []any{}
	for _, d := range defs {
		pid := jsonx.Str(d, "personId")
		name := pid
		_ = store.Pool.QueryRow(ctx, `SELECT COALESCE(data->>'fullName', data->>'name', id) FROM users WHERE id = $1`, pid).Scan(&name)
		steps = append(steps, map[string]any{"title": jsonx.Str(d, "title"), "personId": pid, "personName": name, "status": "pending"})
	}
	data["flow"] = map[string]any{"steps": steps, "current": 0}
	data["status"] = "REVIEW"
	addContractHistory(data, me, "circulated", "")
	if !saveLocked(ctx, w, tx, id, data) {
		return
	}
	contractNote(ctx, []string{pids[0]}, me, id, data, "قرارداد برای نظر و تأیید شما آمد ("+me.Name()+")")
	httpx.OK(w)
}

// POST /api/contracts/{id}/step {decision: "approve" | "return", note}: the person whose turn it is decides
func contractsStep(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	decision := jsonx.Str(body, "decision")
	note := strings.TrimSpace(clean(jsonx.Str(body, "note"), 600))
	if decision != "approve" && decision != "return" {
		httpx.Error(w, http.StatusBadRequest, "تصمیم نادرست است.")
		return
	}
	if decision == "return" && note == "" {
		httpx.Error(w, http.StatusBadRequest, "برای برگرداندن قرارداد، دلیل را بنویسید.")
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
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
	if jsonx.Str(step, "personId") != me.ID() {
		httpx.Error(w, http.StatusForbidden, "نوبت شما نیست؛ این مرحله با «"+jsonx.Str(step, "personName")+"» است.")
		return
	}
	step["at"] = nowISO()
	step["note"] = note
	title := clean(jsonx.Str(data, "title"), 80)
	if decision == "return" {
		step["status"] = "returned"
		data["flowLast"] = map[string]any{"steps": steps, "current": cur} // what was decided is kept for the writer to read
		delete(data, "flow")
		data["status"] = "DRAFT"
		addContractHistory(data, me, "returned", jsonx.Str(step, "title")+": "+note)
		if !saveLocked(ctx, w, tx, id, data) {
			return
		}
		contractNote(ctx, []string{author, jsonx.Str(data, "ownerId")}, me, id, data, "قرارداد «"+title+"» از مرحلهٔ «"+jsonx.Str(step, "title")+"» برگشت: "+note)
		httpx.OK(w)
		return
	}
	step["status"] = "approved"
	cur++
	flow["current"] = cur
	flow["steps"] = steps
	data["flow"] = flow
	addContractHistory(data, me, "approved", jsonx.Str(step, "title")+func() string {
		if note != "" {
			return ": " + note
		}
		return ""
	}())
	if cur >= len(steps) {
		data["status"] = "SUBMITTED"
		addContractHistory(data, me, "submitted", "پایان گردش")
		if !saveLocked(ctx, w, tx, id, data) {
			return
		}
		contractNote(ctx, append(contractSecretariatIDs(ctx, me.ID()), author, jsonx.Str(data, "ownerId")), me, id, data, "گردش قرارداد «"+title+"» تمام شد و برای ثبت در دبیرخانه آماده است")
		httpx.OK(w)
		return
	}
	next, _ := steps[cur].(map[string]any)
	if !saveLocked(ctx, w, tx, id, data) {
		return
	}
	if contractPersonGone(ctx, jsonx.Str(next, "personId")) {
		contractCheckStuck(ctx, id, data) // the next person is gone: the circulation pauses and the administrator is asked
		httpx.OK(w)
		return
	}
	contractNote(ctx, []string{jsonx.Str(next, "personId")}, me, id, data, "قرارداد برای نظر و تأیید شما آمد ("+me.Name()+")")
	httpx.OK(w)
}

// POST /api/contracts/{id}/comment {text, quote}: a comment on the contract (or on a quoted part of it). It is kept for good: no edit, no delete.
func contractsComment(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	text := strings.TrimSpace(clean(jsonx.Str(body, "text"), 2000))
	if text == "" {
		httpx.Error(w, http.StatusBadRequest, "متن کامنت را بنویسید.")
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	tx, data, author, ok := lockContract(ctx, w, id)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	if contractRegistered(jsonx.Str(data, "status")) {
		httpx.Error(w, http.StatusConflict, "قرارداد ثبت و امضا شده است؛ دیگر کامنت تازه‌ای نمی‌پذیرد.")
		return
	}
	take := author == me.ID() || jsonx.Str(data, "ownerId") == me.ID() || contractsSeeAll(me)
	for _, v := range jsonx.Arr(jsonx.Sub(data, "flow"), "steps") {
		if m, ok := v.(map[string]any); ok && jsonx.Str(m, "personId") == me.ID() {
			take = true
		}
	}
	if !take {
		httpx.Forbidden(w)
		return
	}
	if len(jsonx.Arr(data, "comments")) >= 500 {
		httpx.Error(w, http.StatusBadRequest, "تعداد کامنت‌ها به سقف رسیده است.")
		return
	}
	c := map[string]any{"id": "cm-" + strings.ReplaceAll(nowISO(), ":", "")[11:21] + "-" + id[:min(4, len(id))], "at": nowISO(), "by": me.Name(), "byId": me.ID(), "text": text}
	if q := strings.TrimSpace(clean(jsonx.Str(body, "quote"), 400)); q != "" {
		c["quote"] = q
	}
	data["comments"] = append(jsonx.Arr(data, "comments"), c)
	if !saveLocked(ctx, w, tx, id, data) {
		return
	}
	to := []string{author, jsonx.Str(data, "ownerId")}
	for _, v := range jsonx.Arr(jsonx.Sub(data, "flow"), "steps") {
		if m, ok := v.(map[string]any); ok {
			to = append(to, jsonx.Str(m, "personId"))
		}
	}
	contractNote(ctx, to, me, id, data, me.Name()+" روی قرارداد کامنت گذاشت")
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}
