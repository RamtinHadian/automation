package api

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"

	"github.com/jackc/pgx/v5"
)

// Sales-return invoice («فاکتور برگشت از فروش») made from an issued invoice, and the club credit («اعتبار باشگاه») a return can give the customer.
//
// A return is a frozen record kept inside the deal («returns»), written only by this file: the lines and quantities taken back, the amount (the same
// discount and tax percent as the invoice), the reason and who did it. A line can never be returned more than was sold. The invoice itself never changes.
// When the person ticks «اعتبار به باشگاه مشتری», the amount is also written into the club-credit book (settings key «clubCredit»): a list of entries,
// positive when a return gives credit, negative when credit is used. The balance of a customer is the sum of the entries.

// returnRight: administrators, the CEO (canSignOfficialLetters) and whoever the permission table gave «canReturnInvoice» (new rights start with the top managers).
func returnRight(me auth.User) bool {
	return me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters") || jsonx.Bool(me.M, "canReturnInvoice")
}

func creditBalance(entries []any, customerID string) float64 {
	sum := 0.0
	for _, e := range entries {
		if m, ok := e.(map[string]any); ok && jsonx.Str(m, "customerId") == customerID {
			sum += jsonx.Num(m["amount"])
		}
	}
	return sum
}

// creditBook reads the club-credit book inside a transaction and locks it (a second return at the same moment waits).
func creditBook(ctx context.Context, tx pgx.Tx) (jsonx.M, error) {
	if _, err := tx.Exec(ctx, `INSERT INTO settings (key, data) VALUES ('clubCredit', '{"entries":[]}'::jsonb) ON CONFLICT (key) DO NOTHING`); err != nil {
		return nil, err
	}
	var raw []byte
	if err := tx.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'clubCredit' FOR UPDATE`).Scan(&raw); err != nil {
		return nil, err
	}
	d := jsonx.Decode(raw)
	if d == nil {
		d = jsonx.M{}
	}
	return d, nil
}

func creditSave(ctx context.Context, tx pgx.Tx, book jsonx.M) error {
	_, err := tx.Exec(ctx, `UPDATE settings SET data = $1::jsonb WHERE key = 'clubCredit'`, jsonx.Encode(book))
	return err
}

// returnedQty: how much of every invoice line was already taken back by earlier returns.
func returnedQty(returns []any) map[int]float64 {
	out := map[int]float64{}
	for _, r := range returns {
		if rm, ok := r.(map[string]any); ok {
			for _, l := range jsonx.Arr(rm, "lines") {
				if lm, ok := l.(map[string]any); ok {
					out[int(jsonx.Num(lm["i"]))] += jsonx.Num(lm["qty"])
				}
			}
		}
	}
	return out
}

// POST /api/invoice/return {dealId, lines:[{i, qty}], reason, toClub}
func invoiceReturn(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if crmDenied(w, me) {
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	if !returnRight(me) || !invoiceRight(me) {
		httpx.Error(w, http.StatusForbidden, "ثبت فاکتور برگشت از فروش به شما اجازه داده نشده است.")
		return
	}
	reason := strings.TrimSpace(jsonx.Str(body, "reason"))
	if reason == "" {
		httpx.Error(w, http.StatusBadRequest, "دلیل برگشت از فروش را بنویسید.")
		return
	}
	id := strings.TrimSpace(jsonx.Str(body, "dealId"))
	tx, err := store.Pool.Begin(r.Context())
	if err != nil {
		internalError(w)
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	var raw []byte
	var owner string
	if tx.QueryRow(r.Context(), `SELECT data, COALESCE(owner_id, '') FROM crm_deals WHERE id = $1 FOR UPDATE`, id).Scan(&raw, &owner) != nil {
		httpx.Error(w, http.StatusNotFound, "فرصت یا فاکتور پیدا نشد.")
		return
	}
	doc := jsonx.Decode(raw)
	if !crmGate(r, me) && owner != me.ID() && !isManagerOf(crmPeople(r.Context(), me), owner) {
		httpx.Forbidden(w)
		return
	}
	inv := jsonx.Sub(doc, "invoice")
	if jsonx.Str(inv, "status") != "issued" {
		httpx.Error(w, http.StatusConflict, "برگشت از فروش فقط برای فاکتور صادرشده ممکن است (نه باطل‌شده یا در انتظار).")
		return
	}
	items := jsonx.Arr(inv, "items")
	prior := jsonx.Arr(doc, "returns")
	done := returnedQty(prior)
	round := func(x float64) float64 { return math.Floor(x + 0.5) }
	lines := []any{}
	subtotal := 0.0
	seen := map[int]bool{}
	for _, v := range jsonx.Arr(body, "lines") {
		lm, ok := v.(map[string]any)
		if !ok {
			continue
		}
		i, qty := int(jsonx.Num(lm["i"])), jsonx.Num(lm["qty"])
		if qty <= 0 {
			continue
		}
		if i < 0 || i >= len(items) || seen[i] {
			httpx.Error(w, http.StatusBadRequest, "ردیف برگشتی درست نیست.")
			return
		}
		seen[i] = true
		it, _ := items[i].(map[string]any)
		sold := jsonx.Num(it["qty"])
		if qty > sold-done[i]+1e-9 {
			httpx.Error(w, http.StatusBadRequest, "تعداد برگشتی «"+jsonx.Str(it, "title")+"» از آنچه فروخته شده یا هنوز برنگشته بیشتر است.")
			return
		}
		price, off := jsonx.Num(it["unitPrice"]), math.Max(0, jsonx.Num(it["discount"]))
		share := 0.0
		if sold > 0 {
			share = off * qty / sold // the row's own discount follows the share that comes back
		}
		amount := math.Max(0, qty*price-share)
		subtotal += amount
		lines = append(lines, jsonx.M{"i": i, "title": jsonx.Str(it, "title"), "code": jsonx.Str(it, "code"), "unit": jsonx.Str(it, "unit"), "qty": qty, "unitPrice": price, "amount": amount})
	}
	if len(lines) == 0 {
		httpx.Error(w, http.StatusBadRequest, "حداقل یک ردیف با تعداد برگشتی بنویسید.")
		return
	}
	disc := math.Min(100, math.Max(0, jsonx.Num(inv["discountPercent"])))
	tax := math.Min(100, math.Max(0, jsonx.Num(inv["taxPercent"])))
	after := subtotal - round(subtotal*disc/100)
	total := after + round(after*tax/100)
	toClub := jsonx.Bool(body, "toClub") && total > 0
	customerID := jsonx.Str(doc, "customerId")
	if toClub && customerID == "" {
		httpx.Error(w, http.StatusBadRequest, "این فاکتور مشتری ندارد؛ اعتبار باشگاه ممکن نیست.")
		return
	}
	rec := jsonx.M{
		"id": "rt-" + randomHex(6), "number": "BF-" + jsonx.Str(inv, "number") + "-" + strconv.Itoa(len(prior)+1), "at": now(),
		"byId": me.ID(), "byName": me.Name(), "reason": reason, "lines": lines, "amount": total, "invoiceNumber": jsonx.Str(inv, "number"),
		"kind": jsonx.Str(inv, "kind"), "toClub": toClub,
	}
	if toClub {
		book, err := creditBook(r.Context(), tx)
		if err != nil {
			internalError(w)
			return
		}
		entries := jsonx.Arr(book, "entries")
		entries = append(entries, jsonx.M{"id": "cc-" + randomHex(6), "customerId": customerID, "at": now(), "amount": total, "kind": "return",
			"note": "برگشت از فروش " + jsonx.Str(rec, "number") + " (فاکتور " + jsonx.Str(inv, "number") + ")", "dealId": id, "returnId": rec["id"], "byName": me.Name()})
		book["entries"] = entries
		if creditSave(r.Context(), tx, book) != nil {
			internalError(w)
			return
		}
		rec["creditEntryId"] = entries[len(entries)-1].(jsonx.M)["id"]
	}
	doc["returns"] = append(prior, rec)
	doc["updatedAt"] = now()
	if _, err := tx.Exec(r.Context(), `UPDATE crm_deals SET data = $2::jsonb WHERE id = $1`, id, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		internalError(w)
		return
	}
	auditLine(r, me, "WARNING", "فاکتور برگشت از فروش "+jsonx.Str(rec, "number")+" به مبلغ "+strconv.FormatFloat(total, 'f', 0, 64)+(map[bool]string{true: " با اعتبار باشگاه", false: ""})[toClub])
	httpx.JSON(w, http.StatusOK, rec)
}

// visibleCustomerIDs: nil = all customers; else the ones this person owns or manages.
func creditVisible(r *http.Request, me auth.User) map[string]bool {
	if crmGate(r, me) {
		return nil
	}
	out := map[string]bool{}
	rows, _ := store.RawList(r.Context(), `SELECT id FROM crm_customers WHERE owner_id = $1`, me.ID())
	for _, raw := range rows {
		out[strings.Trim(string(raw), `"`)] = true
	}
	return out
}

// GET /api/crm/club-credit[?customerId=]: the balances of all customers (map) or the entries and balance of one.
func clubCreditGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if crmDenied(w, me) {
		return
	}
	entries := jsonx.Arr(settingDoc(r.Context(), "clubCredit"), "entries")
	vis := creditVisible(r, me)
	if cid := strings.TrimSpace(r.URL.Query().Get("customerId")); cid != "" {
		if vis != nil && !vis[cid] {
			httpx.Forbidden(w)
			return
		}
		mine := []any{}
		for _, e := range entries {
			if m, ok := e.(map[string]any); ok && jsonx.Str(m, "customerId") == cid {
				mine = append(mine, m)
			}
		}
		httpx.JSON(w, http.StatusOK, jsonx.M{"balance": creditBalance(entries, cid), "entries": mine})
		return
	}
	bal := map[string]float64{}
	for _, e := range entries {
		if m, ok := e.(map[string]any); ok {
			c := jsonx.Str(m, "customerId")
			if vis == nil || vis[c] {
				bal[c] += jsonx.Num(m["amount"])
			}
		}
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"balances": bal})
}

// POST /api/crm/club-credit/use {customerId, amount, note}: takes credit away (it was used on a purchase); never below zero.
func clubCreditUse(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if crmDenied(w, me) {
		return
	}
	if !returnRight(me) {
		httpx.Error(w, http.StatusForbidden, "کسر از اعتبار باشگاه به شما اجازه داده نشده است.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	cid, amount, note := strings.TrimSpace(jsonx.Str(body, "customerId")), math.Floor(jsonx.Num(body["amount"])), strings.TrimSpace(jsonx.Str(body, "note"))
	if cid == "" || amount <= 0 {
		httpx.Error(w, http.StatusBadRequest, "مشتری و مبلغ کسر را بنویسید.")
		return
	}
	if note == "" {
		httpx.Error(w, http.StatusBadRequest, "بنویسید اعتبار برای چه استفاده شد.")
		return
	}
	tx, err := store.Pool.Begin(r.Context())
	if err != nil {
		internalError(w)
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	book, err := creditBook(r.Context(), tx)
	if err != nil {
		internalError(w)
		return
	}
	entries := jsonx.Arr(book, "entries")
	if amount > creditBalance(entries, cid)+1e-9 {
		httpx.Error(w, http.StatusConflict, "اعتبار مشتری از این مبلغ کمتر است.")
		return
	}
	book["entries"] = append(entries, jsonx.M{"id": "cc-" + randomHex(6), "customerId": cid, "at": now(), "amount": -amount, "kind": "use", "note": note, "byName": me.Name()})
	if creditSave(r.Context(), tx, book) != nil || tx.Commit(r.Context()) != nil {
		internalError(w)
		return
	}
	auditLine(r, me, "WARNING", "کسر از اعتبار باشگاه مشتری به مبلغ "+strconv.FormatFloat(amount, 'f', 0, 64))
	httpx.OK(w)
}

func registerInvoiceReturn(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/invoice/return", auth.Require(invoiceReturn))
	mux.HandleFunc("GET /api/crm/club-credit", auth.Require(clubCreditGet))
	mux.HandleFunc("POST /api/crm/club-credit/use", auth.Require(clubCreditUse))
}
