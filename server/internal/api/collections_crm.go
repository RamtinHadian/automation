package api

import (
	"context"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// The CRM keeps three collections: customers, deals (the sales pipeline) and activities (notes, calls, meetings and
// follow-ups on a customer). Everyone with CRM access sees and can change all of them; only the owner (or an admin)
// can delete a customer or a deal, and only the author (or an admin) can delete an activity.

func now() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }

func crmDenied(w http.ResponseWriter, me auth.User) bool {
	if !me.CanUseCrm() {
		httpx.Forbidden(w)
		return true
	}
	return false
}

// notifyNewOwner tells a person that a customer or deal was given to them by someone else.
func notifyNewOwner(r *http.Request, me auth.User, newOwner, oldOwner, kind, label, title, id string) {
	if newOwner == "" || newOwner == oldOwner || newOwner == me.ID() {
		return
	}
	notify.Notify(r.Context(), []string{newOwner}, notify.Note{
		Kind: "task", Label: label, Title: title + " (" + me.Name() + ")", Body: "", Ref: ref(kind, id), Repeat: true,
	}, me.ID())
}

// ---------- customers ----------

func putCustomer(w http.ResponseWriter, r *http.Request, me auth.User, id string, data jsonx.M) {
	if crmDenied(w, me) {
		return
	}
	var oldOwner string
	var createdAt string
	var raw []byte
	err := store.Pool.QueryRow(r.Context(), `SELECT COALESCE(owner_id, ''), data FROM crm_customers WHERE id = $1`, id).Scan(&oldOwner, &raw)
	exists := err == nil
	if err != nil && err != pgx.ErrNoRows {
		internalError(w)
		return
	}
	if exists {
		createdAt = jsonx.Str(jsonx.Decode(raw), "createdAt")
		if !crmOwnsCustomer(r, me, id) {
			httpx.Error(w, http.StatusForbidden, "این مشتری به شما سپرده نشده است.")
			return
		}
	}
	// a new customer or person is registered only with a mobile number (calls, SMS and the accounting link all work with it); old records are not blocked
	if !exists && mobileRequired(r.Context()) && !hasMobile(jsonx.Strings(data, "phones")) {
		httpx.Error(w, http.StatusBadRequest, "برای ثبت مشتری یا هر شخص، شمارهٔ موبایل لازم است (۱۱ رقم، مثل ۰۹۱۲۳۴۵۶۷۸۹).")
		return
	}
	// a mobile number that already belongs to another customer is refused (for an old record only the numbers that are NEW are checked)
	{
		known := map[string]bool{}
		if exists {
			for _, p := range jsonx.Strings(jsonx.Decode(raw), "phones") {
				if d := digitsOnly(p); len(d) >= 10 {
					known[d[len(d)-10:]] = true
				}
			}
		}
		seen := map[string]bool{}
		for _, p := range jsonx.Strings(data, "phones") {
			d := digitsOnly(p)
			if len(d) < 10 {
				continue
			}
			k := d[len(d)-10:]
			if known[k] {
				continue
			}
			if seen[k] {
				httpx.Error(w, http.StatusConflict, "یک شماره دو بار نوشته شده است.")
				return
			}
			seen[k] = true
			if n, o, dup := phoneOwner(r.Context(), p, id); dup {
				httpx.Error(w, http.StatusConflict, dupMessage(n, o))
				return
			}
		}
	}
	doc := jsonx.Copy(data)
	doc["id"] = id
	if exists && !me.IsAdmin() && !noteLogKept(jsonx.Decode(raw), doc, me.ID()) {
		httpx.Error(w, http.StatusForbidden, "توضیحاتی را که دیگری نوشته فقط خودش یا مدیر کل می‌تواند ویرایش یا حذف کند.")
		return
	}
	if jsonx.Str(doc, "ownerId") == "" {
		doc["ownerId"], doc["ownerName"] = me.ID(), me.Name()
	}
	if createdAt == "" {
		createdAt = jsonx.Str(doc, "createdAt")
		if createdAt == "" {
			createdAt = now()
		}
	}
	doc["createdAt"], doc["updatedAt"] = createdAt, now()
	owner := jsonx.Str(doc, "ownerId")
	if _, err := store.Pool.Exec(r.Context(),
		`INSERT INTO crm_customers (id, owner_id, data) VALUES ($1, $2, $3::jsonb)
		 ON CONFLICT (id) DO UPDATE SET owner_id = $2, data = $3::jsonb`, id, owner, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	if exists && customerSepidarChanged(jsonx.Decode(raw), doc) {
		queueSepidarCustomerEdit(r.Context(), me, id, jsonx.Str(doc, "name"), doc) // an edited customer that is in Sepidar goes there again
	}
	if !exists {
		queueSepidarCustomerNew(r.Context(), me, id, jsonx.Str(doc, "name"), doc) // a new customer goes to Sepidar at once, not at the next full round
	}
	notifyNewOwner(r, me, owner, oldOwner, "customer", "مشتری جدید", "مشتری «"+jsonx.Str(doc, "name")+"» به شما سپرده شد", id)
	if !exists {
		smsAutoCustomer("customer_new", doc, nil) // the welcome message (only when the admin switched it on)
	}
	httpx.OK(w)
}

// noteLogKept: every paragraph of a customer's notes written by somebody else is still there, unchanged (only its writer or a system administrator edits or removes it).
func noteLogKept(before, after jsonx.M, me string) bool {
	now := map[string]bool{}
	for _, e := range jsonx.Arr(after, "noteLog") {
		if m, ok := e.(map[string]any); ok {
			now[jsonx.Str(m, "byId")+"|"+jsonx.Str(m, "at")+"|"+jsonx.Str(m, "text")] = true
		}
	}
	for _, e := range jsonx.Arr(before, "noteLog") {
		m, ok := e.(map[string]any)
		if !ok {
			continue
		}
		by := jsonx.Str(m, "byId")
		if by == "" || by == me {
			continue
		}
		if !now[by+"|"+jsonx.Str(m, "at")+"|"+jsonx.Str(m, "text")] {
			return false
		}
	}
	return true
}

func removeCustomer(w http.ResponseWriter, r *http.Request, me auth.User, id string) {
	if crmDenied(w, me) {
		return
	}
	var owner string
	err := store.Pool.QueryRow(r.Context(), `SELECT COALESCE(owner_id, '') FROM crm_customers WHERE id = $1`, id).Scan(&owner)
	if err == pgx.ErrNoRows {
		httpx.OK(w)
		return
	}
	if err != nil {
		internalError(w)
		return
	}
	// only a system administrator deletes a customer (with all the deals and history that go with it): not even its owner
	_ = owner
	if !me.IsAdmin() {
		httpx.Error(w, http.StatusForbidden, "حذف مشتری فقط با مدیر سیستم است.")
		return
	}
	// The customer's deals and history go with it.
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM crm_activities WHERE customer_id = $1`, id)
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM crm_deals WHERE customer_id = $1`, id)
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM crm_customers WHERE id = $1`, id)
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM sepidar_links WHERE kind = 'customer' AND ref = $1`, id) // its tie to Sepidar goes with it
	_ = os.RemoveAll(filepath.Join(filesDir(), "crm", id))
	httpx.OK(w)
}

// ---------- deals ----------

func putDeal(w http.ResponseWriter, r *http.Request, me auth.User, id string, data jsonx.M) {
	if crmDenied(w, me) {
		return
	}
	var oldOwner string
	var raw []byte
	err := store.Pool.QueryRow(r.Context(), `SELECT COALESCE(owner_id, ''), data FROM crm_deals WHERE id = $1`, id).Scan(&oldOwner, &raw)
	exists := err == nil
	if err != nil && err != pgx.ErrNoRows {
		internalError(w)
		return
	}
	before := jsonx.Decode(raw)
	if exists && !crmGate(r, me) && oldOwner != me.ID() && !jsonx.Contains(jsonx.Strings(before, "coOwnerIds"), me.ID()) && !isManagerOf(crmPeople(r.Context(), me), oldOwner) {
		httpx.Error(w, http.StatusForbidden, "این فرصت فروش به شما سپرده نشده است.")
		return
	}
	if !exists && !crmOwnsCustomer(r, me, jsonx.Str(data, "customerId")) {
		httpx.Error(w, http.StatusForbidden, "این مشتری به شما سپرده نشده است.")
		return
	}
	doc := jsonx.Copy(data)
	doc["id"] = id
	if jsonx.Str(doc, "ownerId") == "" {
		doc["ownerId"], doc["ownerName"] = me.ID(), me.Name()
	}
	created := jsonx.Str(before, "createdAt")
	if created == "" {
		created = jsonx.Str(doc, "createdAt")
		if created == "" {
			created = now()
		}
	}
	doc["createdAt"], doc["updatedAt"] = created, now()
	// the server's own mark that the closing-time reminder was sent (a changed forecast has another key and is reminded again)
	if v, ok := before["closeRemindedFor"]; ok {
		doc["closeRemindedFor"] = v
	}
	// who created the opportunity: written once by the server when it is created, never changed by a later save
	if !exists {
		doc["createdById"], doc["createdByName"] = me.ID(), me.Name()
	} else if jsonx.Str(before, "createdById") != "" {
		doc["createdById"], doc["createdByName"] = before["createdById"], before["createdByName"]
	} else {
		delete(doc, "createdById")
		delete(doc, "createdByName")
	}
	stage := jsonx.Str(doc, "stage")
	enforceProformaAmount(doc)
	healDealAmount(doc)
	// the commission chosen for this sale belongs to the managers (see commissionDealSet): a normal save keeps what is there
	if v, ok := before["commissionOverride"]; ok {
		doc["commissionOverride"] = v
	} else {
		delete(doc, "commissionOverride")
	}
	// the returns of the invoice are written only by the return endpoint: a saved deal keeps what is there and cannot add or remove one
	if v, ok := before["returns"]; ok {
		doc["returns"] = v
	} else {
		delete(doc, "returns")
	}
	if jsonx.Bool(before, "standalone") {
		doc["standalone"] = true
	} else {
		delete(doc, "standalone")
	}
	// a new proforma is refused while the proforma is switched off in the console
	if jsonx.Str(doc, "proformaNumber") != "" && jsonx.Str(before, "proformaNumber") == "" && !jsonx.Bool(doc, "standalone") && !proformaEnabled(r.Context()) {
		httpx.Error(w, http.StatusConflict, "پیش‌فاکتور در این سازمان غیرفعال است.")
		return
	}
	invOK, invViaSepidar := enforceInvoice(w, r, me, before, doc)
	if !invOK {
		return
	}
	if msg := dealRuleViolation(r, me, jsonx.Str(before, "stage"), stage, jsonx.Num(doc["amount"]), jsonx.Str(doc, "proformaNumber")); msg != "" {
		httpx.Error(w, http.StatusForbidden, msg)
		return
	}
	if stage == "WON" || stage == "LOST" {
		if jsonx.Str(before, "closedAt") != "" && jsonx.Str(before, "stage") == stage {
			doc["closedAt"] = before["closedAt"]
		} else {
			doc["closedAt"] = now()
		}
	} else {
		delete(doc, "closedAt")
	}
	owner := jsonx.Str(doc, "ownerId")
	approvalEvent := proformaApprovalGate(r.Context(), me, before, doc)
	// a workflow tied to «proforma.issue»: the system starts it when the proforma is sent for approval (and starts it again when the proforma is changed while it waits)
	if wp := wfTriggerPackage(r.Context(), "proforma.issue"); wp != nil {
		ap, oldAp := jsonx.Sub(doc, "proformaApproval"), jsonx.Sub(before, "proformaApproval")
		startNew := approvalEvent == "pending" && jsonx.Str(ap, "status") == "PENDING"
		if oldWf := jsonx.Str(oldAp, "workflowId"); jsonx.Str(oldAp, "status") == "PENDING" && oldWf != "" && proformaContent(before) != proformaContent(doc) {
			wfCancelInstance(r.Context(), oldWf, me, "پیش‌فاکتور تغییر کرد و گردشکار دوباره شروع شد")
			ap, startNew = jsonx.Copy(oldAp), true
		}
		if startNew {
			vals := wfDealValues(doc, "PROFORMA", jsonx.Str(doc, "proformaNumber"), me, jsonx.Str(doc, "notes"))
			instID, wst, _, werr := wfStartTriggered(r.Context(), wp, me, vals, id)
			if werr != nil {
				httpx.Error(w, http.StatusUnprocessableEntity, "گردشکار پیش‌فاکتور شروع نشد: "+werr.Error())
				return
			}
			ap["status"], ap["requestedBy"], ap["requestedByName"], ap["requestedAt"] = "PENDING", me.ID(), me.Name(), now()
			ap["chain"], ap["step"], ap["steps"], ap["workflowId"], ap["workflowName"] = []any{}, 0, []any{}, instID, wp.Name
			delete(ap, "decision")
			if wst.Status != "running" { // nothing to wait for: it ended at once
				ap["steps"] = wfDecisions(wst)
				if wst.Status == "approved" || wst.Status == "done" {
					ap["status"], approvalEvent = "APPROVED", "approved"
				} else {
					ap["status"], approvalEvent = "REJECTED", "rejected"
					ap["note"] = wfLastComment(wst)
				}
				ap["decidedBy"], ap["decidedByName"], ap["decidedAt"] = me.ID(), me.Name(), now()
			} else {
				approvalEvent = "workflow"
			}
			doc["proformaApproval"] = ap
		}
	}
	// the customer is told about a proforma once per proforma number, when it may reach the customer (after the CEO's
	// approval when the company asks for it); the server remembers the number it told about
	sentNo, no := jsonx.Str(before, "proformaSmsNumber"), jsonx.Str(doc, "proformaNumber")
	if sentNo != "" {
		doc["proformaSmsNumber"] = sentNo
	}
	tellProforma := no != "" && sentNo != no && proformaReadyForCustomer(r.Context(), doc)
	if tellProforma {
		doc["proformaSmsNumber"] = no
	}
	if err := assignInvoiceNumber(r.Context(), doc); err != nil {
		httpx.Error(w, http.StatusConflict, err.Error())
		return
	}
	if _, err := store.Pool.Exec(r.Context(),
		`INSERT INTO crm_deals (id, customer_id, owner_id, data) VALUES ($1, $2, $3, $4::jsonb)
		 ON CONFLICT (id) DO UPDATE SET customer_id = $2, owner_id = $3, data = $4::jsonb`,
		id, jsonx.Str(doc, "customerId"), owner, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	if invViaSepidar {
		queueSepidarInvoice(r.Context(), me, id, doc)
	}
	notifyNewOwner(r, me, owner, oldOwner, "deal", "فرصت فروش", "فرصت «"+jsonx.Str(doc, "title")+"» به شما سپرده شد", id)
	notifyProformaApproval(r, me, approvalEvent, doc, id)
	if !exists {
		smsAutoCustomerID("deal_new", jsonx.Str(doc, "customerId"), nil)
	}
	if tellProforma {
		smsAutoCustomerID("proforma_issued", jsonx.Str(doc, "customerId"), map[string]string{"number": no})
	}
	if stage == "WON" && jsonx.Str(before, "stage") != "WON" {
		smsAutoCustomerID("deal_won", jsonx.Str(doc, "customerId"), nil)
	}
	// Besides the main owner a deal can have more people in charge («coOwnerIds»): they are told when they are added
	// and follow the deal's changes like the owner does.
	coOwners := []string{}
	prevCo := jsonx.Strings(before, "coOwnerIds")
	for _, u := range jsonx.Strings(doc, "coOwnerIds") {
		if u != "" && u != owner && !jsonx.Contains(coOwners, u) {
			coOwners = append(coOwners, u)
		}
	}
	for _, u := range coOwners {
		if !jsonx.Contains(prevCo, u) {
			notifyNewOwner(r, me, u, "", "deal", "فرصت فروش", "فرصت «"+jsonx.Str(doc, "title")+"» به شما نیز سپرده شد", id)
		}
	}
	watchers := []string{}
	if owner != "" && owner == oldOwner {
		watchers = append(watchers, owner)
	}
	for _, u := range coOwners {
		if jsonx.Contains(prevCo, u) {
			watchers = append(watchers, u)
		}
	}
	filtered := watchers[:0]
	for _, u := range watchers {
		if u != me.ID() {
			filtered = append(filtered, u)
		}
	}
	watchers = filtered
	if exists && len(watchers) > 0 {
		if jsonx.Str(before, "stage") != stage {
			notify.Notify(r.Context(), watchers, notify.Note{
				Kind: "task", Label: "تغییر مرحله", Title: "مرحلهٔ فرصت «" + jsonx.Str(doc, "title") + "» تغییر کرد",
				Body: dealStage(jsonx.Str(before, "stage")) + " ← " + dealStage(stage), Ref: ref("deal", id), Repeat: true,
			}, me.ID())
		}
		if jsonx.Str(before, "proformaNumber") == "" && jsonx.Str(doc, "proformaNumber") != "" {
			notify.Notify(r.Context(), watchers, notify.Note{
				Kind: "task", Label: "پیش‌فاکتور", Title: "برای فرصت «" + jsonx.Str(doc, "title") + "» پیش‌فاکتور صادر شد",
				Body: jsonx.Str(doc, "proformaNumber"), Ref: ref("deal", id), Repeat: true,
			}, me.ID())
		}
	}
	if exists && jsonx.Str(before, "stage") != stage {
		autoTask(r.Context(), autoTaskIn{Event: "deal.stage", Key: id + ":" + stage, Actor: me, Owner: jsonx.Str(doc, "ownerId"), Title: "پیگیری فرصت «" + jsonx.Str(doc, "title") + "»: " + dealStage(stage),
			Body: dealStage(jsonx.Str(before, "stage")) + " ← " + dealStage(stage), CustomerID: jsonx.Str(doc, "customerId"), CustomerName: jsonx.Str(doc, "customerName"), SourceKind: "deal", SourceID: id})
	}
	if exists && jsonx.Str(before, "proformaNumber") == "" && jsonx.Str(doc, "proformaNumber") != "" {
		autoTask(r.Context(), autoTaskIn{Event: "proforma.issue", Key: id, Actor: me, Owner: jsonx.Str(doc, "ownerId"), Title: "پیگیری پیش‌فاکتور " + jsonx.Str(doc, "proformaNumber") + " — " + jsonx.Str(doc, "title"),
			Body: "پیش‌فاکتور برای مشتری صادر شد؛ نتیجه را پیگیری کنید.", CustomerID: jsonx.Str(doc, "customerId"), CustomerName: jsonx.Str(doc, "customerName"), SourceKind: "deal", SourceID: id})
	}
	if exists && stage == "WON" && jsonx.Str(before, "stage") != "WON" {
		// Good news goes to the admins.
		rows, err := store.Pool.Query(r.Context(), `SELECT id FROM users WHERE data->>'role' IN ('SUPER_ADMIN')`)
		if err == nil {
			var admins []string
			for rows.Next() {
				var uid string
				if rows.Scan(&uid) == nil {
					admins = append(admins, uid)
				}
			}
			rows.Close()
			notify.Notify(r.Context(), admins, notify.Note{
				Kind: "task", Label: "فروش موفق", Title: "فروش موفق: " + jsonx.Str(doc, "title"),
				Body: "مشتری " + jsonx.Str(doc, "customerName") + " — توسط " + me.Name(), Ref: ref("deal", id), Repeat: true,
			}, me.ID())
		}
	}
	httpx.OK(w)
}

func dealStage(s string) string {
	switch s {
	case "NEW":
		return "جدید"
	case "CONTACTED":
		return "تماس گرفته شد"
	case "PROPOSAL":
		return "پیشنهاد ارسال شد"
	case "NEGOTIATION":
		return "مذاکره"
	case "WON":
		return "فروش موفق"
	case "LOST":
		return "از دست رفت"
	}
	return s
}

func removeDeal(w http.ResponseWriter, r *http.Request, me auth.User, id string) {
	if crmDenied(w, me) {
		return
	}
	var owner string
	var invoiced int
	err := store.Pool.QueryRow(r.Context(), `SELECT COALESCE(owner_id, '') FROM crm_deals WHERE id = $1`, id).Scan(&owner)
	if err == pgx.ErrNoRows {
		httpx.OK(w)
		return
	}
	if err != nil {
		internalError(w)
		return
	}
	_ = store.Pool.QueryRow(r.Context(), `SELECT count(*) FROM crm_deals WHERE id = $1 AND data->'invoice'->>'number' IS NOT NULL`, id).Scan(&invoiced)
	if invoiced > 0 {
		httpx.Error(w, http.StatusConflict, "برای این فرصت فاکتور صادر شده است و حذف نمی‌شود؛ اگر درست نیست، فاکتور را باطل کنید.")
		return
	}
	if !me.IsAdmin() && owner != me.ID() {
		httpx.Forbidden(w)
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM crm_deals WHERE id = $1`, id)
	httpx.OK(w)
}

// ---------- activities (notes, calls, meetings, follow-ups) ----------

func putActivity(w http.ResponseWriter, r *http.Request, me auth.User, id string, data jsonx.M) {
	if crmDenied(w, me) {
		return
	}
	var author string
	var raw []byte
	err := store.Pool.QueryRow(r.Context(), `SELECT COALESCE(owner_id, ''), data FROM crm_activities WHERE id = $1`, id).Scan(&author, &raw)
	exists := err == nil
	if err != nil && err != pgx.ErrNoRows {
		internalError(w)
		return
	}
	if cid := jsonx.Str(data, "customerId"); exists && !crmGate(r, me) && author != me.ID() {
		cid = jsonx.Str(jsonx.Decode(raw), "customerId")
		if !crmOwnsCustomer(r, me, cid) {
			httpx.Error(w, http.StatusForbidden, "این مشتری به شما سپرده نشده است.")
			return
		}
	} else if !exists && !crmOwnsCustomer(r, me, cid) {
		httpx.Error(w, http.StatusForbidden, "این مشتری به شما سپرده نشده است.")
		return
	}
	var doc jsonx.M
	switch {
	case !exists:
		doc = jsonx.Copy(data)
		doc["id"], doc["authorId"], doc["authorName"] = id, me.ID(), me.Name()
		if jsonx.Str(doc, "ownerId") == "" { // whose follow-up it is
			doc["ownerId"], doc["ownerName"] = me.ID(), me.Name()
		}
		doc["createdAt"] = now()
		author = me.ID()
	case me.IsAdmin() || jsonx.Str(jsonx.Decode(raw), "authorId") == me.ID():
		before := jsonx.Decode(raw)
		doc = jsonx.Copy(data)
		doc["id"], doc["authorId"], doc["authorName"], doc["createdAt"] = id, before["authorId"], before["authorName"], before["createdAt"]
	default:
		// Anyone with CRM access may tick a follow-up as done; nothing else.
		doc = jsonx.Decode(raw)
		if v, ok := data["done"]; ok {
			doc["done"] = v
		}
	}
	if jsonx.Bool(doc, "done") && jsonx.Str(doc, "doneAt") == "" {
		doc["doneAt"] = now()
	}
	if !jsonx.Bool(doc, "done") {
		delete(doc, "doneAt")
	}
	if _, err := store.Pool.Exec(r.Context(),
		`INSERT INTO crm_activities (id, customer_id, owner_id, data) VALUES ($1, $2, $3, $4::jsonb)
		 ON CONFLICT (id) DO UPDATE SET customer_id = $2, owner_id = $3, data = $4::jsonb`,
		id, jsonx.Str(doc, "customerId"), jsonx.Str(doc, "ownerId"), jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	// A note, call or meeting added to a customer that belongs to someone else tells its owner.
	if !exists && jsonx.Str(doc, "type") != "FOLLOWUP" {
		var custOwner, custName string
		_ = store.Pool.QueryRow(r.Context(), `SELECT COALESCE(owner_id, ''), COALESCE(data->>'name', '') FROM crm_customers WHERE id = $1`, jsonx.Str(doc, "customerId")).Scan(&custOwner, &custName)
		if custOwner != "" && custOwner != me.ID() {
			notify.Notify(r.Context(), []string{custOwner}, notify.Note{
				Kind: "task", Label: "سابقهٔ جدید", Title: "سابقهٔ جدید برای مشتری «" + custName + "»",
				Body: strings.TrimSpace(jsonx.Str(doc, "text")), Ref: ref("customer", jsonx.Str(doc, "customerId")), Repeat: true,
			}, me.ID())
		}
	}
	// A follow-up given to someone else tells them right away.
	if !exists && jsonx.Str(doc, "type") == "FOLLOWUP" {
		notifyNewOwner(r, me, jsonx.Str(doc, "ownerId"), "", "customer", "پیگیری جدید", "پیگیری مشتری برای شما ثبت شد: "+strings.TrimSpace(jsonx.Str(doc, "text")), jsonx.Str(doc, "customerId"))
	}
	httpx.OK(w)
}

func removeActivity(w http.ResponseWriter, r *http.Request, me auth.User, id string) {
	if crmDenied(w, me) {
		return
	}
	var raw []byte
	err := store.Pool.QueryRow(r.Context(), `SELECT data FROM crm_activities WHERE id = $1`, id).Scan(&raw)
	if err == pgx.ErrNoRows {
		httpx.OK(w)
		return
	}
	if err != nil {
		internalError(w)
		return
	}
	if !me.IsAdmin() && jsonx.Str(jsonx.Decode(raw), "authorId") != me.ID() {
		httpx.Forbidden(w)
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM crm_activities WHERE id = $1`, id)
	httpx.OK(w)
}

// proformaReadyForCustomer is true when the proforma may be told to the customer: no approval is asked for, or the CEO approved it.
func proformaReadyForCustomer(ctx context.Context, doc jsonx.M) bool {
	required, _ := proformaApprovalConfig(ctx, jsonx.Str(doc, "proformaIssuerId"))
	return !required || jsonx.Str(jsonx.Sub(doc, "proformaApproval"), "status") == "approved"
}

// mobileRequired: the console switch «شمارهٔ موبایل واجب باشد» (on unless the administrator switched it off).
func mobileRequired(ctx context.Context) bool {
	var v *string
	_ = store.Pool.QueryRow(ctx, `SELECT data->>'requireMobile' FROM settings WHERE key = 'main'`).Scan(&v)
	return v == nil || *v != "false"
}

// hasMobile: at least one of the numbers is a complete Iranian mobile («09…» with 11 digits, also written +98…, 0098… or 98…, with Persian digits).
func hasMobile(phones []string) bool {
	for _, p := range phones {
		var d []rune
		for _, r := range p {
			switch {
			case r >= '0' && r <= '9':
				d = append(d, r)
			case r >= '۰' && r <= '۹':
				d = append(d, '0'+(r-'۰'))
			case r >= '٠' && r <= '٩':
				d = append(d, '0'+(r-'٠'))
			}
		}
		n := string(d)
		switch {
		case strings.HasPrefix(n, "0098"):
			n = "0" + n[4:]
		case strings.HasPrefix(n, "98") && len(n) == 12:
			n = "0" + n[2:]
		case len(n) == 10 && n[0] == '9':
			n = "0" + n
		}
		if len(n) == 11 && strings.HasPrefix(n, "09") {
			return true
		}
	}
	return false
}

// enforceProformaAmount: the money of an issued proforma is worked out here, from its rows, with the same rule the page uses (row total = quantity x price
// minus the row discount; the percentage discount on the sum; tax on what is left). The amount the page sent is not believed: a changed page, or a call of
// the API by hand, cannot make a proforma worth something else than its rows. Percentages are kept between 0 and 100 and rows cannot have negative
// quantities or prices. Deals without priced rows keep the amount that was typed.
// healDealAmount: an opportunity that has a unit price but a total of 0 (the total was never written, or was lost on the way) gets the total «quantity x unit price»,
// so the price somebody gave is never shown as 0 on the board, in the reports or on the invoice.
func healDealAmount(doc jsonx.M) {
	if jsonx.Num(doc["amount"]) > 0 {
		return
	}
	if price := jsonx.Num(doc["unitPrice"]); price > 0 {
		qty := math.Max(1, jsonx.Num(doc["quantity"]))
		doc["amount"] = math.Floor(price*qty + 0.5)
	}
}

func enforceProformaAmount(doc jsonx.M) {
	if jsonx.Str(doc, "proformaNumber") == "" {
		return
	}
	rows := jsonx.Arr(doc, "items")
	priced := false
	for _, v := range rows {
		if it, ok := v.(map[string]any); ok && jsonx.Num(it["unitPrice"]) != 0 {
			priced = true
		}
	}
	clamp := func(x, lo, hi float64) float64 { return math.Min(hi, math.Max(lo, x)) }
	disc := clamp(jsonx.Num(doc["discountPercent"]), 0, 100)
	tax := clamp(jsonx.Num(doc["taxPercent"]), 0, 100)
	if _, has := doc["discountPercent"]; has {
		doc["discountPercent"] = disc
	}
	if _, has := doc["taxPercent"]; has {
		doc["taxPercent"] = tax
	}
	if !priced {
		return
	}
	round := func(x float64) float64 { return math.Floor(x + 0.5) } // like the page: halves go up
	subtotal := 0.0
	for _, v := range rows {
		it, ok := v.(map[string]any)
		if !ok {
			continue
		}
		qty, price, off := math.Max(0, jsonx.Num(it["qty"])), math.Max(0, jsonx.Num(it["unitPrice"])), math.Max(0, jsonx.Num(it["discount"]))
		it["qty"], it["unitPrice"] = qty, price
		if _, has := it["discount"]; has {
			it["discount"] = off
		}
		subtotal += math.Max(0, qty*price-off)
	}
	after := subtotal - round(subtotal*disc/100)
	doc["amount"] = after + round(after*tax/100)
}
