package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jalali"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// Contracts («قراردادها», in «امور اداری»): every contract of the company in one place, with its own SECRETARIAT («دبیرخانه»).
//
//	DRAFT       the writer is still working on it (alone he sees it; the AI helps to write it)
//	SUBMITTED   sent to the secretariat to be registered
//	REGISTERED  the secretariat gave it a number in the register («ق-۱۴۰۵-۰۰۰۱», a new count every Jalali year); from now on the text is locked
//	ACTIVE      signed and running
//	COMPLETED   finished normally
//	TERMINATED  cancelled
//
// Who sees what: the writer and the colleague named as responsible see their own contracts; the secretariat people, the people given the right
// «دیدن همهٔ قراردادها», the managing director and the administrators see every contract. Only the secretariat people (right «دبیرخانهٔ قراردادها»)
// and the administrators register a contract and move it between the later statuses. A registered contract is never deleted (the register is a
// record): the database itself refuses it.

func contractsAllowed(me auth.User) bool { return !subOff(me, "files.contracts") }

// the secretariat: only the CEO (the authorised signer) and the person the CEO names (flag canRegisterContracts); registers the contracts, keeps the register
func contractsSecretariat(me auth.User) bool {
	return jsonx.Bool(me.M, "canSignOfficialLetters") || jsonx.Bool(me.M, "canRegisterContracts")
}

func contractsSeeAll(me auth.User) bool {
	return contractsSecretariat(me) || jsonx.Bool(me.M, "canSeeAllContracts") || jsonx.Bool(me.M, "canSignOfficialLetters")
}

func contractRegistered(status string) bool {
	return status == "REGISTERED" || status == "ACTIVE" || status == "COMPLETED" || status == "TERMINATED"
}

// contractNumber builds the register number from the pattern of the console («تنظیمات ← قراردادها»): {PREFIX} {YYYY} {YY} and a run of N for the serial.
func contractNumber(cfg jsonx.M, year, seq int) string {
	pattern := strings.TrimSpace(jsonx.Str(cfg, "pattern"))
	if pattern == "" || len(pattern) > 60 {
		pattern = "{PREFIX}-{YYYY}-{NNNN}"
	}
	prefix := strings.TrimSpace(jsonx.Str(cfg, "prefix"))
	if prefix == "" {
		prefix = "ق"
	}
	out := strings.ReplaceAll(pattern, "{PREFIX}", clean(prefix, 12))
	out = strings.ReplaceAll(out, "{YYYY}", fmt.Sprintf("%d", year))
	out = strings.ReplaceAll(out, "{YY}", fmt.Sprintf("%02d", year%100))
	for l := 8; l >= 1; l-- {
		out = strings.ReplaceAll(out, "{"+strings.Repeat("N", l)+"}", fmt.Sprintf("%0*d", l, seq))
	}
	return out
}

// mainSettings is the system settings of the console («تنظیمات سیستم»: names, numbering, limits …), the document the browser saves as `settings`
func mainSettings(ctx context.Context) jsonx.M {
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'main'`).Scan(&raw)
	if m := jsonx.Decode(raw); m != nil {
		return m
	}
	return jsonx.M{}
}

func nowISO() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }

func addContractHistory(data jsonx.M, me auth.User, action, note string) {
	h := jsonx.Arr(data, "history")
	e := map[string]any{"at": nowISO(), "by": me.Name(), "byId": me.ID(), "action": action}
	if note != "" {
		e["note"] = clean(note, 300)
	}
	data["history"] = append(h, e)
}

// GET /api/contracts: the contracts this person may see, newest first
func contractsList(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	q := `SELECT data FROM contracts ORDER BY created_at DESC LIMIT 3000`
	args := []any{}
	if !contractsSeeAll(me) {
		q = `SELECT data FROM contracts WHERE author_id = $1 OR COALESCE(data->>'ownerId', '') = $1 OR data->'flow'->'steps' @> jsonb_build_array(jsonb_build_object('personId', $1::text)) ORDER BY created_at DESC LIMIT 3000`
		args = append(args, me.ID())
	}
	rows, err := store.Pool.Query(r.Context(), q, args...)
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
	httpx.JSON(w, http.StatusOK, map[string]any{
		"contracts": out,
		"rights":    map[string]any{"secretariat": contractsSecretariat(me), "seeAll": contractsSeeAll(me)},
	})
}

// the keys a client may not set: the server keeps them
var contractServerKeys = []string{"id", "authorId", "authorName", "status", "number", "registeredAt", "registeredById", "registeredByName", "history", "createdAt", "statusNote", "statusAt", "flow", "comments", "scans"}

// PUT /api/contracts/{id}: create a contract, or change one that is not registered yet
func contractsPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	if id == "" || len(id) > 64 {
		httpx.Error(w, http.StatusBadRequest, "شناسه نادرست است.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	data := jsonx.Copy(body)
	if strings.TrimSpace(jsonx.Str(data, "title")) == "" {
		httpx.Error(w, http.StatusBadRequest, "عنوان قرارداد را بنویسید.")
		return
	}
	want := jsonx.Str(body, "status") // only «DRAFT» or «SUBMITTED» may be asked for here
	var author string
	var prev jsonx.M
	var raw []byte
	existed := store.Pool.QueryRow(ctx, `SELECT author_id, data FROM contracts WHERE id = $1`, id).Scan(&author, &raw) == nil
	if existed {
		prev = jsonx.Decode(raw)
		if author != me.ID() && !contractsSecretariat(me) {
			httpx.Forbidden(w)
			return
		}
		if jsonx.Str(prev, "status") == "REVIEW" {
			httpx.Error(w, http.StatusConflict, "قرارداد در گردش است و تا پایان گردش (یا برگشت) تغییر نمی‌کند؛ نظر خود را به‌صورت کامنت بنویسید.")
			return
		}
		if contractRegistered(jsonx.Str(prev, "status")) {
			httpx.Error(w, http.StatusConflict, "قرارداد ثبت‌شده در دبیرخانه قفل است و متنش تغییر نمی‌کند؛ برای اصلاح، قرارداد تازه‌ای (الحاقیه) بسازید.")
			return
		}
	} else {
		author = me.ID()
		prev = jsonx.M{}
	}
	for _, k := range contractServerKeys {
		delete(data, k)
	}
	// the text and the long fields are cut to a sane size
	data["title"] = clean(jsonx.Str(data, "title"), 200)
	for _, k := range []string{"partyName", "partyContact", "subject", "kind", "ownerName"} {
		data[k] = clean(jsonx.Str(data, k), 300)
	}
	if b := jsonx.Str(data, "body"); len([]rune(b)) > 200000 {
		httpx.Error(w, http.StatusBadRequest, "متن قرارداد خیلی بلند است.")
		return
	}
	if o := strings.TrimSpace(jsonx.Str(data, "ownerId")); o != "" {
		if len(inactiveAmong(ctx, []string{o})) > 0 {
			httpx.Error(w, http.StatusBadRequest, "کارمند غیرفعال را نمی‌شود مسئول قرارداد کرد.")
			return
		}
	}
	// the people who sign (printed in the signature boxes): at most 10, short texts
	cleanSigners := []any{}
	for _, v := range jsonx.Arr(data, "signers") {
		if m, ok := v.(map[string]any); ok && len(cleanSigners) < 10 {
			cleanSigners = append(cleanSigners, map[string]any{"role": clean(jsonx.Str(m, "role"), 40), "name": clean(jsonx.Str(m, "name"), 100), "position": clean(jsonx.Str(m, "position"), 100), "details": clean(jsonx.Str(m, "details"), 200)})
		}
	}
	data["signers"] = cleanSigners
	data["id"] = id
	data["authorId"] = author
	if existed {
		data["authorName"] = jsonx.Str(prev, "authorName")
		data["createdAt"] = jsonx.Str(prev, "createdAt")
		data["history"] = jsonx.Arr(prev, "history")
		if c := jsonx.Arr(prev, "comments"); len(c) > 0 {
			data["comments"] = c // the comments are kept as they are: nobody edits or removes them
		}
	} else {
		data["authorName"] = me.Name()
		data["createdAt"] = nowISO()
	}
	status := "DRAFT"
	if want == "SUBMITTED" {
		status = "SUBMITTED"
		if strings.TrimSpace(jsonx.Str(data, "partyName")) == "" {
			httpx.Error(w, http.StatusBadRequest, "برای ارسال به دبیرخانه، نام طرف قرارداد را بنویسید.")
			return
		}
		if len([]rune(strings.TrimSpace(jsonx.Str(data, "body")))) < 20 {
			httpx.Error(w, http.StatusBadRequest, "برای ارسال به دبیرخانه، متن قرارداد را بنویسید (یا از هوش مصنوعی بخواهید پیش‌نویس بنویسد).")
			return
		}
	}
	if !existed {
		addContractHistory(data, me, "created", "")
	}
	if status == "SUBMITTED" && jsonx.Str(prev, "status") != "SUBMITTED" {
		addContractHistory(data, me, "submitted", "")
	}
	data["status"] = status
	if _, err := store.Pool.Exec(ctx,
		`INSERT INTO contracts (id, author_id, data) VALUES ($1, $2, $3::jsonb)
		 ON CONFLICT (id) DO UPDATE SET data = $3::jsonb, updated_at = now()`, id, author, jsonx.Encode(data)); err != nil {
		internalError(w)
		return
	}
	// the secretariat hears about a contract that waits for a number
	if status == "SUBMITTED" && jsonx.Str(prev, "status") != "SUBMITTED" {
		ids := contractSecretariatIDs(ctx, me.ID())
		if len(ids) > 0 {
			notify.Notify(ctx, ids, notify.Note{Kind: "file", Label: "قرارداد", Title: "قرارداد «" + clean(jsonx.Str(data, "title"), 80) + "» برای ثبت در دبیرخانه آمد (" + me.Name() + ")", Body: "طرف قرارداد: " + jsonx.Str(data, "partyName"), Ref: jsonx.M{"type": "contract", "id": id}}, me.ID())
		}
	}
	httpx.OK(w)
}

// the people of the secretariat (administrators and those given the right), but not the person himself
func contractSecretariatIDs(ctx context.Context, except string) []string {
	rows, err := store.Pool.Query(ctx, `SELECT id FROM users WHERE id <> $1 AND COALESCE(data->>'isActive', 'true') <> 'false' AND (data->>'canRegisterContracts' = 'true' OR data->>'role' = 'SUPER_ADMIN')`, except)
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

// POST /api/contracts/{id}/register: the secretariat gives the contract its number in the register
func contractsRegister(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) || !contractsSecretariat(me) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	tx, err := store.Pool.Begin(ctx)
	if err != nil {
		internalError(w)
		return
	}
	defer tx.Rollback(ctx)
	var raw []byte
	if tx.QueryRow(ctx, `SELECT data FROM contracts WHERE id = $1 FOR UPDATE`, id).Scan(&raw) != nil {
		httpx.Error(w, http.StatusNotFound, "قرارداد پیدا نشد.")
		return
	}
	data := jsonx.Decode(raw)
	if contractRegistered(jsonx.Str(data, "status")) {
		httpx.Error(w, http.StatusConflict, "این قرارداد قبلاً در دبیرخانه ثبت شده است.")
		return
	}
	if strings.TrimSpace(jsonx.Str(data, "partyName")) == "" || len([]rune(strings.TrimSpace(jsonx.Str(data, "body")))) < 20 {
		httpx.Error(w, http.StatusBadRequest, "قرارداد بدون طرف قرارداد یا بدون متن را نمی‌شود ثبت کرد.")
		return
	}
	n := time.Now()
	jy, _, _ := jalali.FromGregorian(n.Year(), int(n.Month()), n.Day())
	var seq int
	if err := tx.QueryRow(ctx, `INSERT INTO contract_seq (year, n) VALUES ($1, 1) ON CONFLICT (year) DO UPDATE SET n = contract_seq.n + 1 RETURNING n`, jy).Scan(&seq); err != nil {
		internalError(w)
		return
	}
	cfgM := jsonx.Sub(mainSettings(ctx), "contractsConfig")
	if st := jsonx.Int(cfgM, "start"); st > 1 && seq < st {
		seq = st
		if _, err := tx.Exec(ctx, `UPDATE contract_seq SET n = $2 WHERE year = $1`, jy, seq); err != nil {
			internalError(w)
			return
		}
	}
	data["number"] = contractNumber(cfgM, jy, seq)
	data["registeredAt"] = nowISO()
	data["registeredById"] = me.ID()
	data["registeredByName"] = me.Name()
	data["status"] = "REGISTERED"
	addContractHistory(data, me, "registered", jsonx.Str(data, "number"))
	if _, err := tx.Exec(ctx, `UPDATE contracts SET data = $2::jsonb, updated_at = now() WHERE id = $1`, id, jsonx.Encode(data)); err != nil {
		internalError(w)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w)
		return
	}
	who := []string{jsonx.Str(data, "authorId")}
	if o := jsonx.Str(data, "ownerId"); o != "" && o != who[0] {
		who = append(who, o)
	}
	out := []string{}
	for _, u := range who {
		if u != "" && u != me.ID() {
			out = append(out, u)
		}
	}
	if len(out) > 0 {
		notify.Notify(ctx, out, notify.Note{Kind: "file", Label: "قرارداد", Title: "قرارداد «" + clean(jsonx.Str(data, "title"), 80) + "» در دبیرخانه ثبت شد: " + jsonx.Str(data, "number"), Ref: jsonx.M{"type": "contract", "id": id}}, me.ID())
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "number": data["number"]})
}

// POST /api/contracts/{id}/status {status: ACTIVE | COMPLETED | TERMINATED, note}: the secretariat moves a registered contract on
func contractsStatus(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) || !contractsSecretariat(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	next := jsonx.Str(body, "status")
	if next != "ACTIVE" && next != "COMPLETED" && next != "TERMINATED" {
		httpx.Error(w, http.StatusBadRequest, "وضعیت نادرست است.")
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT data FROM contracts WHERE id = $1`, id).Scan(&raw) != nil {
		httpx.Error(w, http.StatusNotFound, "قرارداد پیدا نشد.")
		return
	}
	data := jsonx.Decode(raw)
	if !contractRegistered(jsonx.Str(data, "status")) {
		httpx.Error(w, http.StatusConflict, "ابتدا قرارداد باید در دبیرخانه ثبت شود.")
		return
	}
	data["status"] = next
	data["statusAt"] = nowISO()
	data["statusNote"] = clean(jsonx.Str(body, "note"), 300)
	addContractHistory(data, me, "status:"+next, jsonx.Str(body, "note"))
	if _, err := store.Pool.Exec(ctx, `UPDATE contracts SET data = $2::jsonb, updated_at = now() WHERE id = $1`, id, jsonx.Encode(data)); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

// DELETE /api/contracts/{id}: only a contract that is not registered, by its writer or the secretariat
func contractsDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	var author string
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT author_id, data FROM contracts WHERE id = $1`, id).Scan(&author, &raw) != nil {
		httpx.OK(w)
		return
	}
	if d := jsonx.Decode(raw); len(jsonx.Arr(d, "comments")) > 0 || jsonx.Str(d, "status") == "REVIEW" {
		httpx.Error(w, http.StatusConflict, "قراردادی که در گردش است یا کامنت دارد حذف نمی‌شود (کامنت‌ها ماندگارند).")
		return
	}
	if contractRegistered(jsonx.Str(jsonx.Decode(raw), "status")) {
		httpx.Error(w, http.StatusConflict, "قرارداد ثبت‌شده در دبیرخانه در دفتر ثبت می‌ماند و حذف نمی‌شود (در صورت لزوم آن را «فسخ‌شده» کنید).")
		return
	}
	if author != me.ID() && !contractsSecretariat(me) {
		httpx.Forbidden(w)
		return
	}
	if _, err := store.Pool.Exec(ctx, `DELETE FROM contracts WHERE id = $1`, id); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

func registerContracts(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/contracts", auth.Require(contractsList))
	mux.HandleFunc("PUT /api/contracts/{id}", auth.Require(contractsPut))
	mux.HandleFunc("POST /api/contracts/{id}/register", auth.Require(contractsRegister))
	mux.HandleFunc("POST /api/contracts/{id}/status", auth.Require(contractsStatus))
	mux.HandleFunc("DELETE /api/contracts/{id}", auth.Require(contractsDelete))
	mux.HandleFunc("POST /api/contracts/{id}/circulate", auth.Require(contractsCirculate))
	mux.HandleFunc("POST /api/contracts/{id}/step", auth.Require(contractsStep))
	mux.HandleFunc("POST /api/contracts/{id}/comment", auth.Require(contractsComment))
	mux.HandleFunc("POST /api/contracts/{id}/scans", auth.Require(contractScanAdd))
	mux.HandleFunc("GET /api/contracts/{id}/scans/{sid}", auth.Require(contractScanGet))
	mux.HandleFunc("DELETE /api/contracts/{id}/scans/{sid}", auth.Require(contractScanDelete))
	mux.HandleFunc("GET /api/contract-templates", auth.Require(contractTemplatesList))
	mux.HandleFunc("PUT /api/contract-templates/{id}", auth.Require(contractTemplatesPut))
	mux.HandleFunc("DELETE /api/contract-templates/{id}", auth.Require(contractTemplatesDelete))
	mux.HandleFunc("POST /api/contracts/ai", auth.Require(contractsAi))
}
