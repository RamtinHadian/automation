package api

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// The Sepidar bridge. Sepidar's web service answers only on the accounting computer, so the server never calls it: a person asks here
// (a "job"), the small program on the accounting computer (tools/sepidar) picks the job up, does it in Sepidar and reports the result back.
// What the program reads from Sepidar (invoices, bank accounts, price lists, customers' balances…) is kept here as a copy ("cache").
// Who may ask for what is set per person in the console (user.sepidarPerms); administrators may do everything.

// sepidarPerms are the rights a person can be given (the keys are what the console sends).
var sepidarPerms = []struct{ Key, Title string }{
	{"view", "دیدن همهٔ اطلاعات (فاکتورها، قیمت‌ها، مانده مشتری، وضعیت اتصال، بروزرسانی)"},
	{"viewInvoices", "دیدن فاکتورهای فروش"},
	{"viewPrices", "دیدن قیمت‌ها"},
	{"viewBalance", "دیدن مانده و وضعیت مالی مشتری"},
	{"viewCredit", "دیدن مانده اعتبار مشتری"},
	{"callFinance", "نمایش وضعیت مالی مشتری در پاپ‌آپ تماس"},
	{"refresh", "بروزرسانی اطلاعات سپیدار"},
	{"customer", "ثبت و بروزرسانی مشتری در سپیدار (هر دو)"},
	{"customerNew", "ثبت مشتری تازه در سپیدار"},
	{"customerUpdate", "بروزرسانی مشتریِ ثبت‌شده در سپیدار"},
	{"quotation", "پیش‌فاکتور: ارسال، بستن و حذف (همه)"},
	{"quotationSend", "ارسال پیش‌فاکتور به سپیدار"},
	{"quotationClose", "بستن و بازکردن پیش‌فاکتور"},
	{"quotationDelete", "حذف پیش‌فاکتور از سپیدار"},
	{"invoice", "صدور فاکتور فروش از روی پیش‌فاکتور"},
	{"receipt", "ثبت دریافتی (رسید) برای فاکتور"},
}

// a broad right includes the small ones under it (so what people were given before keeps working); a small right can also be given alone
var sepidarImplies = map[string][]string{
	"view": {"viewInvoices", "viewPrices", "viewBalance", "viewCredit", "callFinance", "refresh"},
	// whoever could see the balance before the pop-up right existed keeps seeing it there
	"viewBalance": {"callFinance"},
	"customer":    {"customerNew", "customerUpdate"},
	"quotation":   {"quotationSend", "quotationClose", "quotationDelete"},
}

// the jobs and the right each one needs
var sepidarJobs = map[string]struct{ Perm, Title string }{
	"customer.send":        {"customerNew", "ثبت یا بروزرسانی مشتری"},
	"quotation.send":       {"quotationSend", "ارسال پیش‌فاکتور"},
	"quotation.close":      {"quotationClose", "بستن پیش‌فاکتور"},
	"quotation.unclose":    {"quotationClose", "بازکردن پیش‌فاکتور"},
	"quotation.delete":     {"quotationDelete", "حذف پیش‌فاکتور"},
	"invoice.fromProforma": {"invoice", "صدور فاکتور"},
	"invoice.fromHoormand": {"invoice", "ارسال فاکتور هورمند به سپیدار"},
	"receipt.add":          {"receipt", "ثبت دریافتی"},
	"refresh":              {"refresh", "بروزرسانی اطلاعات سپیدار"},
}

// what the program may store as a copy of Sepidar's data
var sepidarCaches = map[string]bool{"sepidarCustomers": true, "invoices": true, "banks": true, "bankAccounts": true, "priceNotes": true, "saleTypes": true, "currencies": true, "customerGroups": true, "balances": true, "quotations": true, "toolReport": true, "saleDocs": true, "stockDocs": true, "invoicesExcel": true}

func sepidarCan(me auth.User, perm string) bool {
	if me.IsAdmin() {
		return true
	}
	have := jsonx.Strings(me.M, "sepidarPerms")
	if jsonx.Contains(have, perm) {
		return true
	}
	for broad, small := range sepidarImplies {
		if jsonx.Contains(have, broad) && jsonx.Contains(small, perm) {
			return true
		}
	}
	return false
}

// which right shows which copy of Sepidar's data (the rest are lists the forms need: banks, accounts, sale types…)
func sepidarCanSeeCache(me auth.User, key string) bool {
	switch key {
	case "invoices", "invoicesExcel", "quotations", "saleDocs":
		return sepidarCan(me, "viewInvoices") || sepidarCan(me, "receipt") || sepidarCan(me, "invoice")
	case "priceNotes":
		return sepidarCan(me, "viewPrices")
	case "balances":
		return sepidarCan(me, "viewBalance")
	case "sepidarCustomers":
		return false
	case "toolReport": // the program's own log: the top admin and the CEO only
		return sepidarTop(me)
	}
	return sepidarAny(me)
}

// sepidarTop: the connection tools (pairing code, tool files, tool log, «refresh Sepidar») are for the top admin and the CEO only.
func sepidarTop(me auth.User) bool {
	return jsonx.Str(me.M, "role") == "SUPER_ADMIN" || jsonx.Bool(me.M, "canSignOfficialLetters")
}

func sepidarAny(me auth.User) bool {
	return me.IsAdmin() || len(jsonx.Strings(me.M, "sepidarPerms")) > 0
}

// sepidarConnectedSince: when the program's present unbroken connection began ("" when unknown).
func sepidarConnectedSince(ctx context.Context) string {
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'sepidarConnector'`).Scan(&raw)
	return jsonx.Str(jsonx.Decode(raw), "since")
}

// the newest version of the program that this server carries (written in its main file as TOOL_VERSION)
func sepidarToolLatest() string {
	b, err := os.ReadFile(filepath.Join(sepidarToolDir(), "sepidar-sync.mjs"))
	if err != nil {
		return ""
	}
	m := regexp.MustCompile(`TOOL_VERSION\s*=\s*'([0-9.]+)'`).FindSubmatch(b)
	if m == nil {
		return ""
	}
	return string(m[1])
}

func sepidarToolVersion(ctx context.Context) string {
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'sepidarConnector'`).Scan(&raw)
	return jsonx.Str(jsonx.Decode(raw), "toolVersion")
}

func sepidarConnectorSeen(ctx context.Context) (seen, version string) {
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'sepidarConnector'`).Scan(&raw)
	d := jsonx.Decode(raw)
	return jsonx.Str(d, "lastSeenAt"), jsonx.Str(d, "name")
}

// GET /api/sepidar/tool-files: the program's current files as one zip, for a manager to copy onto the accounting computer by hand (needed once,
// when the program there is too old to update itself). The settings and the key of the program are not in it.
func sepidarToolZip(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarTop(me) {
		httpx.Forbidden(w)
		return
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	added := 0
	for _, name := range sepidarToolFiles {
		b, err := os.ReadFile(filepath.Join(sepidarToolDir(), name))
		if err != nil {
			continue
		}
		f, err := zw.Create(name)
		if err != nil {
			internalError(w)
			return
		}
		_, _ = f.Write(b)
		added++
	}
	_ = zw.Close()
	if added == 0 {
		httpx.Error(w, http.StatusNotFound, "فایل‌های برنامه روی این سرور نیست.")
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="sepidar-tool-update.zip"`)
	_, _ = w.Write(buf.Bytes())
}

// GET /api/sepidar/connected: whether the Sepidar program has ever connected to this Hoormand (any signed-in person may ask; it switches on
// the Sepidar parts of the customer form).
func sepidarConnected(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	seen, _ := sepidarConnectorSeen(ctx)
	choice := sepidarChoice(ctx)
	if choice == "" {
		choice = "auto"
	}
	// alive: the program took Hoormand's requests within the last 3 minutes (the page shows a warning on top when Sepidar is on but this is false)
	alive := false
	if t, err := time.Parse("2006-01-02T15:04:05.000Z", seen); err == nil && time.Since(t) < 3*time.Minute {
		alive = true
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"connected": sepidarEnabled(ctx), "choice": choice, "seen": seen != "", "alive": alive, "seenAt": seen, "since": sepidarConnectedSince(ctx), "toolVersion": sepidarToolVersion(ctx), "toolLatest": sepidarToolLatest()})
}

// sepidarChoice is what the manager picked in the console: «yes» (سپیدار دارم), «no» (سپیدار ندارم) or "" (not picked yet).
func sepidarChoice(ctx context.Context) string {
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'sepidarSwitch'`).Scan(&raw)
	v := jsonx.Str(jsonx.Decode(raw), "value")
	if v == "yes" || v == "no" {
		return v
	}
	return ""
}

// sepidarEnabled: the Sepidar menus, the Sepidar parts of the customer and the warehouse that follows Sepidar exist only where the manager said «yes»;
// nothing picked = on when the program has connected before (installations that worked before keep working).
func sepidarEnabled(ctx context.Context) bool {
	switch sepidarChoice(ctx) {
	case "yes":
		return true
	case "no":
		return false
	}
	seen, _ := sepidarConnectorSeen(ctx)
	return seen != ""
}

// PUT /api/sepidar/switch {value: "yes" | "no"} (administrators): «سپیدار دارم / ندارم». Without Sepidar the warehouse is Hoormand's own.
func sepidarSetSwitch(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !me.IsAdmin() {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	v := jsonx.Str(body, "value")
	if v != "yes" && v != "no" {
		httpx.Error(w, http.StatusBadRequest, "گزینهٔ نامعتبر است.")
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `INSERT INTO settings (key, data) VALUES ('sepidarSwitch', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = $1::jsonb`, jsonx.Encode(jsonx.M{"value": v}))
	if v == "no" {
		whStoreMode(r.Context(), "standalone", "", false) // the warehouse is Hoormand's own from now on
	}
	auditLine(r, me, "WARNING", "سپیدار: "+map[string]string{"yes": "دارم (منوها و ارتباط با سپیدار فعال)", "no": "ندارم (منوهای سپیدار برداشته و انبار مستقل شد)"}[v])
	httpx.OK(w)
}

// GET /api/sepidar: everything the Sepidar page shows (according to the person's rights)
func sepidarState(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarAny(me) || !sepidarEnabled(r.Context()) {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	// a job that nobody answered for ten minutes is over
	_, _ = store.Pool.Exec(ctx, `UPDATE sepidar_jobs SET status = 'failed', finished_at = now(), result = jsonb_build_object('message', 'برنامهٔ سپیدار جواب نداد (روشن بودن برنامهٔ واسط را بررسی کنید).')
		WHERE (status = 'running' AND started_at < now() - interval '10 minutes') OR (status = 'pending' AND created_at < now() - interval '30 minutes')`)
	perms := []string{}
	for _, p := range sepidarPerms {
		if sepidarCan(me, p.Key) {
			perms = append(perms, p.Key)
		}
	}
	seen, name := sepidarConnectorSeen(ctx)
	out := map[string]any{"perms": perms, "permList": sepidarPerms, "connectorSeenAt": seen, "connectorName": name, "jobKinds": sepidarJobs}
	jobs := []jsonx.M{}
	rows, err := store.Pool.Query(ctx, `SELECT id, kind, data, status, created_by_name, created_at, finished_at, result FROM sepidar_jobs ORDER BY created_at DESC LIMIT 60`)
	if err == nil {
		for rows.Next() {
			var id, kind, status, by string
			var data, res []byte
			var created time.Time
			var fin *time.Time
			if rows.Scan(&id, &kind, &data, &status, &by, &created, &fin, &res) == nil {
				j := jsonx.M{"id": id, "kind": kind, "data": jsonx.Decode(data), "status": status, "by": by, "createdAt": created.Format(time.RFC3339), "result": jsonx.Decode(res)}
				if fin != nil {
					j["finishedAt"] = fin.Format(time.RFC3339)
				}
				jobs = append(jobs, j)
			}
		}
		rows.Close()
	}
	out["jobs"] = jobs
	links := []jsonx.M{}
	rows, err = store.Pool.Query(ctx, `SELECT kind, ref, sepidar_id, number, data, updated_at FROM sepidar_links ORDER BY updated_at DESC LIMIT 2000`)
	if err == nil {
		for rows.Next() {
			var kind, ref string
			var sid int64
			var number *int64
			var data []byte
			var at time.Time
			if rows.Scan(&kind, &ref, &sid, &number, &data, &at) == nil {
				l := jsonx.M{"kind": kind, "ref": ref, "sepidarId": sid, "data": jsonx.Decode(data), "at": at.Format(time.RFC3339)}
				if number != nil {
					l["number"] = *number
				}
				links = append(links, l)
			}
		}
		rows.Close()
	}
	out["links"] = links
	{
		cache := map[string]any{}
		rows, err = store.Pool.Query(ctx, `SELECT key, data, updated_at FROM sepidar_cache`)
		if err == nil {
			for rows.Next() {
				var key string
				var data []byte
				var at time.Time
				if rows.Scan(&key, &data, &at) == nil && sepidarCanSeeCache(me, key) { // the full list is only for the duplicate check
					var v any
					_ = json.Unmarshal(data, &v)
					cache[key] = jsonx.M{"items": v, "at": at.Format(time.RFC3339)}
				}
			}
			rows.Close()
		}
		out["cache"] = cache
	}
	jsonTagged(w, r, out, "connectorSeenAt") // polled every few seconds by the Sepidar page: «304» when nothing changed
}

// POST /api/sepidar/jobs {kind, dealId | customerId, bankAccountId, amount, date, description}
func sepidarJobCreate(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarEnabled(r.Context()) {
		httpx.Error(w, http.StatusConflict, "سپیدار برای این سامانه خاموش است.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	kind := jsonx.Str(body, "kind")
	def, known := sepidarJobs[kind]
	if !known {
		httpx.Error(w, http.StatusBadRequest, "نوع درخواست نامعتبر است.")
		return
	}
	allowed := sepidarCan(me, def.Perm)
	if kind == "customer.send" {
		allowed = sepidarCan(me, "customerNew") || sepidarCan(me, "customerUpdate") // decided below by whether the customer is in Sepidar already
	}
	if !allowed {
		httpx.Error(w, http.StatusForbidden, "اجازهٔ «"+def.Title+"» برای شما در کنسول مدیریت باز نشده است.")
		return
	}
	ctx := r.Context()
	bad := func(msg string) { httpx.Error(w, http.StatusBadRequest, msg) }
	data := jsonx.M{}
	ref := ""
	hasLink := func(kind, ref string) bool {
		var n int
		_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM sepidar_links WHERE kind = $1 AND ref = $2`, kind, ref).Scan(&n)
		return n > 0
	}
	switch kind {
	case "customer.send":
		ref = strings.TrimSpace(jsonx.Str(body, "customerId"))
		var n int
		_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM crm_customers WHERE id = $1`, ref).Scan(&n)
		if n == 0 {
			bad("مشتری پیدا نشد.")
			return
		}
		need, what := "customerNew", "ثبت مشتری تازه در سپیدار"
		if hasLink("customer", ref) {
			need, what = "customerUpdate", "بروزرسانی مشتری در سپیدار"
		}
		if !sepidarCan(me, need) {
			httpx.Error(w, http.StatusForbidden, "اجازهٔ «"+what+"» برای شما در کنسول مدیریت باز نشده است.")
			return
		}
		data["customerId"] = ref
	case "quotation.send", "quotation.close", "quotation.unclose", "quotation.delete", "invoice.fromProforma", "invoice.fromHoormand", "receipt.add":
		ref = strings.TrimSpace(jsonx.Str(body, "dealId"))
		var raw []byte
		if store.Pool.QueryRow(ctx, `SELECT data FROM crm_deals WHERE id = $1`, ref).Scan(&raw) != nil {
			bad("فرصت فروش پیدا نشد.")
			return
		}
		d := jsonx.Decode(raw)
		data["dealId"], data["title"] = ref, jsonx.Str(d, "customerName")
		switch kind {
		case "quotation.send":
			if jsonx.Str(d, "proformaNumber") == "" || len(jsonx.Arr(d, "items")) == 0 {
				bad("این فرصت پیش‌فاکتور شماره‌دار با ردیف کالا ندارد.")
				return
			}
			if hasLink("quotation", ref) {
				bad("پیش‌فاکتور این فرصت قبلاً در سپیدار ثبت شده است.")
				return
			}
		case "quotation.close", "quotation.unclose", "quotation.delete":
			if !hasLink("quotation", ref) {
				bad("پیش‌فاکتور این فرصت هنوز در سپیدار ثبت نشده است.")
				return
			}
			if kind == "quotation.delete" && hasLink("invoice", ref) {
				bad("از این پیش‌فاکتور فاکتور صادر شده و حذفش ممکن نیست.")
				return
			}
		case "invoice.fromProforma":
			if !hasLink("quotation", ref) {
				bad("اول پیش‌فاکتور باید در سپیدار ثبت شود.")
				return
			}
			if hasLink("invoice", ref) {
				bad("فاکتور این پیش‌فاکتور قبلاً صادر شده است.")
				return
			}
		case "invoice.fromHoormand":
			// the invoice made in Hoormand (official or unofficial) goes to Sepidar: its lines make a quotation there (when none exists yet) and Sepidar issues the invoice from it
			inv := jsonx.Sub(d, "invoice")
			if (jsonx.Str(inv, "number") == "" && jsonx.Str(inv, "status") != "pending") || jsonx.Str(inv, "status") == "cancelled" {
				bad("برای این فرصت فاکتور صادرشدهٔ هورمند وجود ندارد (یا باطل شده است).")
				return
			}
			if hasLink("invoice", ref) {
				bad("فاکتور این فرصت قبلاً در سپیدار صادر شده است.")
				return
			}
			if !hasLink("quotation", ref) && !sepidarCan(me, "quotationSend") {
				bad("برای فرستادن فاکتور باید پیش‌فاکتور هم در سپیدار ثبت شود و اجازهٔ «ارسال پیش‌فاکتور به سپیدار» برای شما باز نشده است.")
				return
			}
			data["invoiceNumber"] = jsonx.Str(inv, "number")
		case "receipt.add":
			if !hasLink("invoice", ref) {
				bad("اول فاکتور باید صادر شود.")
				return
			}
			amount, okA := whNum(body, "amount")
			if !okA || amount <= 0 {
				bad("مبلغ دریافتی را درست بنویسید.")
				return
			}
			acc := whCode(jsonx.Str(body, "bankAccountId"))
			if acc == "" {
				bad("حساب بانکی را انتخاب کنید.")
				return
			}
			date := jsonx.Str(body, "date")
			if !whDocDate.MatchString(date) {
				bad("تاریخ دریافت را بنویسید.")
				return
			}
			data["amount"], data["bankAccountId"], data["date"], data["description"] = amount, acc, date, whText(body, "description", 200)
			ref = ref + "#" + randomHex(3)
		}
	case "refresh":
		if !sepidarTop(me) {
			httpx.Forbidden(w)
			return
		}
		ref = "refresh"
	}
	// the program needs the number Sepidar gave the record it works on
	linkOf := func(kind, ref string) {
		var sid int64
		if store.Pool.QueryRow(ctx, `SELECT sepidar_id FROM sepidar_links WHERE kind = $1 AND ref = $2`, kind, ref).Scan(&sid) == nil {
			data["sepidarId"] = sid
		}
	}
	switch kind {
	case "quotation.close", "quotation.unclose", "quotation.delete", "invoice.fromProforma", "invoice.fromHoormand":
		linkOf("quotation", jsonx.Str(data, "dealId"))
	case "receipt.add":
		linkOf("invoice", jsonx.Str(data, "dealId"))
	}
	// the same request is not queued twice while the first is still waiting
	var dup int
	_ = store.Pool.QueryRow(ctx, `SELECT count(*) FROM sepidar_jobs WHERE kind = $1 AND ref = $2 AND status IN ('pending', 'running')`, kind, ref).Scan(&dup)
	if dup > 0 {
		httpx.Error(w, http.StatusConflict, "همین درخواست در صف است؛ چند لحظه صبر کنید.")
		return
	}
	id := "sj-" + randomHex(6)
	if _, err := store.Pool.Exec(ctx, `INSERT INTO sepidar_jobs (id, kind, ref, data, created_by, created_by_name) VALUES ($1, $2, $3, $4::jsonb, $5, $6)`, id, kind, ref, jsonx.Encode(data), me.ID(), me.Name()); err != nil {
		internalError(w)
		return
	}
	auditLine(r, me, "INFO", "درخواست سپیدار: "+def.Title)
	httpx.JSON(w, http.StatusOK, map[string]any{"id": id})
}

// POST /api/sepidar/jobs/{id}/cancel: only a waiting job, by who asked or an administrator
func sepidarJobCancel(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	tag, err := store.Pool.Exec(r.Context(), `UPDATE sepidar_jobs SET status = 'cancelled', finished_at = now() WHERE id = $1 AND status = 'pending' AND (created_by = $2 OR $3)`, r.PathValue("id"), me.ID(), me.IsAdmin())
	if err != nil {
		internalError(w)
		return
	}
	if tag.RowsAffected() == 0 {
		httpx.Error(w, http.StatusConflict, "این درخواست دیگر قابل لغو نیست.")
		return
	}
	httpx.OK(w)
}

// ---------- the program on the accounting computer ----------

func sepidarBeat(ctx context.Context, keyName, toolVersion string) {
	// "since": when the present unbroken connection began (a silence of more than 3 minutes starts a new one); the page says how long it has been connected
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'sepidarConnector'`).Scan(&raw)
	prev := jsonx.Decode(raw)
	since := jsonx.Str(prev, "since")
	if t, err := time.Parse("2006-01-02T15:04:05.000Z", jsonx.Str(prev, "lastSeenAt")); err != nil || time.Since(t) > 3*time.Minute || since == "" {
		since = now()
	}
	if toolVersion == "" {
		toolVersion = jsonx.Str(prev, "toolVersion") // an older program does not say it
	}
	d := jsonx.M{"lastSeenAt": now(), "name": keyName, "since": since, "toolVersion": toolVersion}
	_, _ = store.Pool.Exec(ctx, `INSERT INTO settings (key, data) VALUES ('sepidarConnector', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = $1::jsonb`, jsonx.Encode(d))
}

// GET /api/ext/v1/sepidar/jobs: the waiting jobs (they become «running»). Only this call tells Hoormand that the program is alive ("connected" on the page): the other calls
// (looking for a new version, sending copies of Sepidar's data) say nothing about whether the requests of Hoormand's people are being taken.
func extSepidarJobs(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
	ctx := r.Context()
	ver := r.URL.Query().Get("v")
	if len(ver) > 20 {
		ver = ver[:20]
	}
	sepidarBeat(ctx, k.Name, ver)
	rows, err := store.Pool.Query(ctx, `UPDATE sepidar_jobs SET status = 'running', started_at = now() WHERE id IN (SELECT id FROM sepidar_jobs WHERE status = 'pending' ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING id, kind, data`)
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	out := []jsonx.M{}
	for rows.Next() {
		var id, kind string
		var data []byte
		if rows.Scan(&id, &kind, &data) == nil {
			out = append(out, jsonx.M{"id": id, "kind": kind, "data": jsonx.Decode(data)})
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"jobs": out})
}

// POST /api/ext/v1/sepidar/jobs/{id}/result {ok, message, sepidarId, number, data}
func extSepidarResult(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	var kind, ref, by string
	var data []byte
	if store.Pool.QueryRow(ctx, `SELECT kind, ref, data, created_by FROM sepidar_jobs WHERE id = $1 AND status = 'running'`, id).Scan(&kind, &ref, &data, &by) != nil {
		httpx.Error(w, http.StatusNotFound, "این درخواست در حال انجام نیست.")
		return
	}
	success := jsonx.Bool(body, "ok")
	msg := whText(body, "message", 1200)
	status := "done"
	if !success {
		status = "failed"
	}
	res := jsonx.M{"message": msg}
	if n, ok := whNum(body, "number"); ok {
		res["number"] = n
	}
	if _, err := store.Pool.Exec(ctx, `UPDATE sepidar_jobs SET status = $2, finished_at = now(), result = $3::jsonb WHERE id = $1`, id, status, jsonx.Encode(res)); err != nil {
		internalError(w)
		return
	}
	d := jsonx.Decode(data)
	if !success && by != "" {
		// whoever asked for it (or whose edit made the request) is told at once, with the reason, as a notification and a pop-up
		what := sepidarJobs[kind].Title
		if what == "" {
			what = "درخواست سپیدار"
		}
		if t := jsonx.Str(d, "title"); t != "" {
			what += " «" + cutRunes(t, 60) + "»"
		}
		reason := msg
		if reason == "" {
			reason = "سپیدار دلیلی نگفت؛ در منوی سپیدار، تب «درخواست‌ها» را ببینید."
		}
		notify.Notify(ctx, []string{by}, notify.Note{
			Kind: "alert", Label: "در سپیدار انجام نشد", Title: what + " در سپیدار انجام نشد", Body: reason, Ref: jsonx.M{"type": "sepidar", "id": id}, Repeat: true,
		}, "")
	}
	if success && by != "" {
		// the requester is told the request was done too; when Sepidar did it only partly (the message says something «نشد») it is a warning
		what := sepidarJobs[kind].Title
		if what == "" {
			what = "درخواست سپیدار"
		}
		if t := jsonx.Str(d, "title"); t != "" {
			what += " «" + cutRunes(t, 60) + "»"
		}
		label, nk, title := "در سپیدار انجام شد", "task", what+" در سپیدار انجام شد"
		if strings.Contains(msg, "نشد") || strings.Contains(msg, "عوض نکرد") || strings.Contains(msg, "ولی") || strings.Contains(msg, "هنوز") {
			label, nk, title = "در سپیدار ناقص انجام شد", "alert", what+" در سپیدار انجام شد، ولی بخشی از آن نشد"
		}
		notify.Notify(ctx, []string{by}, notify.Note{
			Kind: nk, Label: label, Title: title, Body: msg, Ref: jsonx.M{"type": "sepidar", "id": id}, Repeat: true,
		}, "")
	}
	if success {
		sid, hasID := whNum(body, "sepidarId")
		number, hasNum := whNum(body, "number")
		save := func(lk, lref string) {
			var num any
			if hasNum {
				num = int64(number)
			}
			_, _ = store.Pool.Exec(ctx, `INSERT INTO sepidar_links (kind, ref, sepidar_id, number, data) VALUES ($1, $2, $3, $4, $5::jsonb)
				ON CONFLICT (kind, ref) DO UPDATE SET sepidar_id = $3, number = $4, data = $5::jsonb, updated_at = now()`, lk, lref, int64(sid), num, jsonx.Encode(jsonx.Sub(body, "data")))
		}
		switch kind {
		case "customer.send":
			if hasID {
				save("customer", jsonx.Str(d, "customerId"))
			}
		case "quotation.send":
			if hasID {
				save("quotation", jsonx.Str(d, "dealId"))
			}
		case "quotation.delete":
			_, _ = store.Pool.Exec(ctx, `DELETE FROM sepidar_links WHERE kind = 'quotation' AND ref = $1`, jsonx.Str(d, "dealId"))
		case "invoice.fromProforma":
			if hasID {
				save("invoice", jsonx.Str(d, "dealId"))
			}
		case "invoice.fromHoormand":
			if hasID {
				deal := jsonx.Str(d, "dealId")
				save("invoice", deal)
				// when the quotation was made by this very job, it is remembered too (so it can be closed or deleted from Hoormand later)
				if qid, ok := whNum(body, "quotationId"); ok && qid > 0 {
					qn, hasQ := whNum(body, "quotationNumber")
					var qnum any
					if hasQ {
						qnum = int64(qn)
					}
					_, _ = store.Pool.Exec(ctx, `INSERT INTO sepidar_links (kind, ref, sepidar_id, number, data) VALUES ('quotation', $1, $2, $3, '{}'::jsonb)
						ON CONFLICT (kind, ref) DO NOTHING`, deal, int64(qid), qnum)
				}
				// an invoice that was waiting for its number takes Sepidar's (the same number in both)
				num := strconv.FormatInt(int64(sid), 10)
				if hasNum {
					num = strconv.FormatInt(int64(number), 10)
				}
				_, _ = store.Pool.Exec(ctx, `UPDATE crm_deals SET data = jsonb_set(jsonb_set(jsonb_set(data, '{invoice,number}', to_jsonb($2::text)), '{invoice,status}', '"issued"'), '{invoice,issuedAt}', to_jsonb($3::text))
					WHERE id = $1 AND data->'invoice'->>'status' = 'pending'`, deal, num, now())
				// the Hoormand invoice remembers where it went (the invoice itself never changes; only this note is added)
				_, _ = store.Pool.Exec(ctx, `UPDATE crm_deals SET data = jsonb_set(data, '{invoice,sepidar}', $2::jsonb) WHERE id = $1 AND data->'invoice' IS NOT NULL`,
					deal, jsonx.Encode(jsonx.M{"id": int64(sid), "number": number, "at": now()}))
				// numbered by the counter: Sepidar's number must be the same as Hoormand's
				if hasNum {
					checkInvoiceNumberMatch(ctx, deal, int64(number), by)
				}
			}
		case "receipt.add":
			if hasID {
				rd := jsonx.Sub(body, "data")
				if rd == nil {
					rd = jsonx.M{}
				}
				rd["amount"], rd["date"], rd["dealId"] = d["amount"], d["date"], d["dealId"]
				body["data"] = rd
				save("receipt", jsonx.Str(d, "dealId")+"#"+id)
			}
		}
	} else if kind == "invoice.fromHoormand" {
		// Sepidar did not issue it: the invoice that was waiting for its number is withdrawn (the person was told why); they can try again
		_, _ = store.Pool.Exec(ctx, `UPDATE crm_deals SET data = data #- '{invoice}' WHERE id = $1 AND data->'invoice'->>'status' = 'pending'`, jsonx.Str(d, "dealId"))
		if by != "" {
			notify.Notify(ctx, []string{by}, notify.Note{Kind: "alert", Label: "سپیدار", Title: "صدور فاکتور در سپیدار انجام نشد", Body: msg, Ref: ref0("sepidar", id)}, "")
		}
	} else if by != "" {
		title := sepidarJobs[kind].Title
		notify.Notify(ctx, []string{by}, notify.Note{Kind: "alert", Label: "سپیدار", Title: title + " انجام نشد", Body: msg, Ref: ref0("sepidar", id)}, "")
	}
	httpx.OK(w)
}

func ref0(kind, id string) jsonx.M { return jsonx.M{"type": kind, "id": id} }

// ---------- the program on the accounting computer updates itself from here ----------
// The server holds a copy of the program's files (the Docker image carries them, so they are updated from Git together with the app);
// the program compares its own files with this list and downloads what differs. Only these names can ever be served.
var sepidarToolFiles = []string{"sepidar-sync.mjs", "sepidar-client.mjs", "console-fa.mjs", "config-help.mjs", "ui.mjs", "updater.mjs", "Vazirmatn-Regular.woff2", "Vazirmatn-Bold.woff2", "Beroozresani-va-Ejra-Dobare.cmd", "Diag-Faktor.cmd", "start-watch.vbs"}

func sepidarToolDir() string {
	if d := os.Getenv("SEPIDAR_TOOL_DIR"); d != "" {
		return d
	}
	return "/app/sepidar-tool"
}

// GET /api/ext/v1/sepidar/tool: {version, files:[{name, sha256, size}]}; version is a short hash of all the files
func extSepidarTool(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
	files := []jsonx.M{}
	all := sha256.New()
	for _, name := range sepidarToolFiles {
		b, err := os.ReadFile(filepath.Join(sepidarToolDir(), name))
		if err != nil {
			continue // a file this server does not carry is not offered
		}
		sum := sha256.Sum256(b)
		h := hex.EncodeToString(sum[:])
		all.Write([]byte(name + h))
		files = append(files, jsonx.M{"name": name, "sha256": h, "size": len(b)})
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"version": hex.EncodeToString(all.Sum(nil))[:12], "files": files})
}

// GET /api/ext/v1/sepidar/tool/{name}: one file of the program
func extSepidarToolFile(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
	name := r.PathValue("name")
	if !jsonx.Contains(sepidarToolFiles, name) {
		httpx.Error(w, http.StatusNotFound, "فایل پیدا نشد.")
		return
	}
	b, err := os.ReadFile(filepath.Join(sepidarToolDir(), name))
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "فایل پیدا نشد.")
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(b)
}

// ---------- the financial position of a customer (for the call pop-up and the Sepidar page) ----------

// cacheItems reads one copy of Sepidar's data (a list of objects) and when it was taken.
func cacheItems(ctx context.Context, key string) ([]map[string]any, string) {
	var raw []byte
	var at time.Time
	if store.Pool.QueryRow(ctx, `SELECT data, updated_at FROM sepidar_cache WHERE key = $1`, key).Scan(&raw, &at) != nil {
		return nil, ""
	}
	var list []map[string]any
	_ = json.Unmarshal(raw, &list)
	return list, at.Format(time.RFC3339)
}

// GET /api/sepidar/finance/{customerId}: the balance and the latest invoices of the customer in Sepidar, from the copy the program keeps up to date.
// Only people who may see Sepidar's data AND may work with this customer get it (a salesperson does not see a colleague's customer's money).
func sepidarFinance(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarEnabled(r.Context()) {
		httpx.Forbidden(w)
		return
	}
	seeBalance, seeCredit, seeInvoices := sepidarCan(me, "viewBalance"), sepidarCan(me, "viewCredit"), sepidarCan(me, "viewInvoices")
	if !seeBalance && !seeCredit && !seeInvoices {
		httpx.Forbidden(w)
		return
	}
	cid := r.PathValue("customerId")
	// the call pop-up: only for people given «نمایش وضعیت مالی در پاپ‌آپ تماس»; whoever sees every call of the company sees the caller's money too
	fromCall := r.URL.Query().Get("for") == "call"
	if fromCall && !sepidarCan(me, "callFinance") {
		httpx.Forbidden(w)
		return
	}
	watcher := fromCall && (me.IsAdmin() || jsonx.Bool(me.M, "canSeeAllCalls"))
	if !watcher && !crmOwnsCustomer(r, me, cid) {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	var sid int64
	if store.Pool.QueryRow(ctx, `SELECT sepidar_id FROM sepidar_links WHERE kind = 'customer' AND ref = $1`, cid).Scan(&sid) != nil {
		// not tied by Hoormand's tool: the customer may still exist in Sepidar under the same phone number or national code
		sid = 0
		var raw []byte
		if store.Pool.QueryRow(ctx, `SELECT data FROM crm_customers WHERE id = $1`, cid).Scan(&raw) == nil {
			var doc map[string]any
			_ = json.Unmarshal(raw, &doc)
			var keys []string
			for _, p := range jsonx.Strings(doc, "phones") {
				if d := digitsOnly(p); len(d) >= 9 {
					keys = append(keys, d[len(d)-9:])
				}
			}
			if d := digitsOnly(jsonx.Str(doc, "phone")); len(d) >= 9 {
				keys = append(keys, d[len(d)-9:])
			}
			nat := digitsOnly(jsonx.Str(doc, "nationalCode"))
			if found, _ := sepidarCustomerMatches(r, keys, nat, digitsOnly(jsonx.Str(doc, "nationalId")), ""); len(found) > 0 {
				if n, ok := found[0]["sepidarId"].(int64); ok {
					sid = n
				}
			}
		}
		if sid == 0 {
			httpx.JSON(w, http.StatusOK, map[string]any{"linked": false})
			return
		}
	}
	out := map[string]any{"linked": true, "sepidarId": sid}
	balances, balAt := cacheItems(ctx, "balances")
	for _, b := range balances {
		if id, _ := whNum(b, "CustomerID"); int64(id) == sid {
			out["title"] = jsonx.Str(b, "Title")
			// the balance: «Remainder»; a copy of the sync tool that could not find it wrote 0 for everybody (every debtor looked «settled»), so a 0 next to a real
			// «remainder without cheques» is read as that figure, and a missing / null balance stays unknown (the page says «مانده نامشخص»)
			rem, okRem := whNum(b, "Remainder")
			if alt, okAlt := whNum(b, "RemainderWithoutCheque"); okAlt && alt != 0 && (!okRem || rem == 0) {
				rem, okRem = alt, true
			}
			if okRem && seeBalance {
				out["remainder"] = rem
			}
			if v, ok := whNum(b, "CreditRemainder"); ok && seeCredit {
				out["creditRemainder"] = v
			}
			break
		}
	}
	out["balanceAt"] = balAt
	if u := sepidarMoneyUnit(ctx); u != "" {
		out["currencyTitle"] = u
	}
	invoices, invAt := cacheItems(ctx, "invoices")
	last := []jsonx.M{}
	var total, unpaidSum float64
	var count int
	unpaid := []jsonx.M{}
	paidByHoormand := paidInvoiceNumbers(ctx)
	for _, i := range invoices {
		if ref, _ := whNum(i, "CustomerRef"); int64(ref) != sid {
			continue
		}
		net, _ := whNum(i, "NetPrice")
		total += net
		count++
		num, _ := whNum(i, "Number")
		last = append(last, jsonx.M{"number": int64(num), "date": jsonx.Str(i, "Date"), "net": net})
		// what Sepidar still wants for this invoice (its own «remaining»); an invoice whose issuing in Hoormand said «paid» is left out
		if rm, ok := whNum(i, "RemainingAmount"); ok && rm > 0 && !paidByHoormand[int64(num)] && seeInvoices {
			unpaidSum += rm
			unpaid = append(unpaid, jsonx.M{"number": int64(num), "date": jsonx.Str(i, "Date"), "remaining": rm})
		}
	}
	if seeInvoices {
		out["unpaidSum"], out["unpaidInvoices"] = unpaidSum, unpaid
	}
	// newest first, three of them
	for a := 0; a < len(last); a++ {
		for b := a + 1; b < len(last); b++ {
			if jsonx.Str(last[b], "date") > jsonx.Str(last[a], "date") {
				last[a], last[b] = last[b], last[a]
			}
		}
	}
	if len(last) > 3 {
		last = last[:3]
	}
	out["invoices"] = last
	out["invoiceCount"] = count
	out["invoiceTotal"] = total
	out["invoicesAt"] = invAt
	if !seeInvoices {
		for _, k := range []string{"invoices", "invoiceCount", "invoiceTotal", "invoicesAt"} {
			delete(out, k)
		}
	}
	// the count and the sum of a customer's invoices are totals of sales: the managing director's only
	if !jsonx.Bool(me.M, "canSignOfficialLetters") {
		delete(out, "invoiceCount")
		delete(out, "invoiceTotal")
	}
	if !seeBalance && !seeCredit {
		delete(out, "balanceAt")
	}
	httpx.JSON(w, http.StatusOK, out)
}


// sepidarMoneyUnit is the name of Sepidar's main currency («ریال» / «تومان»), from the copy of its currencies; "" when it is not known yet.
func sepidarMoneyUnit(ctx context.Context) string {
	list, _ := cacheItems(ctx, "currencies")
	title := ""
	for _, c := range list {
		t := strings.TrimSpace(jsonx.Str(c, "Title"))
		if t == "" {
			continue
		}
		if title == "" {
			title = t
		}
		if jsonx.Bool(c, "IsMain") {
			return t
		}
	}
	return title
}


// sepidarRemainders: Sepidar's customer id → balance (positive = debtor), for the customers whose balance is known.
func sepidarRemainders(ctx context.Context) map[int64]float64 {
	balances, _ := cacheItems(ctx, "balances")
	out := map[int64]float64{}
	for _, b := range balances {
		id, ok := whNum(b, "CustomerID")
		if !ok {
			continue
		}
		rem, okRem := whNum(b, "Remainder")
		if alt, okAlt := whNum(b, "RemainderWithoutCheque"); okAlt && alt != 0 && (!okRem || rem == 0) {
			rem, okRem = alt, true
		}
		if okRem {
			out[int64(id)] = rem
		}
	}
	return out
}

// GET /api/sepidar/debtors: every customer of this person that owes money in Sepidar, {customerId: amount} (the list of «بدهکاران» and its total).
// Same rights as the balance on the customer page: «نمایش مانده حساب», and only the customers this person may work with.
func sepidarDebtors(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarEnabled(r.Context()) || !sepidarCan(me, "viewBalance") {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	remOf := sepidarRemainders(ctx)
	debt := map[string]float64{}
	if rows, err := store.Pool.Query(ctx, `SELECT ref, sepidar_id FROM sepidar_links WHERE kind = 'customer'`); err == nil {
		for rows.Next() {
			var ref string
			var sid int64
			if rows.Scan(&ref, &sid) == nil {
				if rem, ok := remOf[sid]; ok && rem > 0 {
					debt[ref] = rem
				}
			}
		}
		rows.Close()
	}
	if !crmGate(r, me) && len(debt) > 0 {
		ids := make([]string, 0, len(debt))
		for id := range debt {
			ids = append(ids, id)
		}
		mine := map[string]bool{}
		if rows, err := store.Pool.Query(ctx, `SELECT m.id FROM `+crmMyCustomerIDs+` m WHERE m.id = ANY($3::text[])`, me.ID(), crmPeople(ctx, me), ids); err == nil {
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					mine[id] = true
				}
			}
			rows.Close()
		}
		for id := range debt {
			if !mine[id] {
				delete(debt, id)
			}
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"items": debt, "currencyTitle": sepidarMoneyUnit(ctx)})
}

// POST /api/sepidar/finance-brief {ids: [customerId...]}: for the customer cards, one short word for each customer that is tied to Sepidar and that the
// person may work with: the balance (positive = debtor). Same rights as the full page: «نمایش مانده حساب» and the customer must be his.
func sepidarFinanceBrief(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarEnabled(r.Context()) || !sepidarCan(me, "viewBalance") {
		httpx.Forbidden(w)
		return
	}
	var body struct {
		IDs []string `json:"ids"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body) != nil || len(body.IDs) == 0 {
		httpx.JSON(w, http.StatusOK, map[string]any{"items": map[string]any{}})
		return
	}
	if len(body.IDs) > 120 {
		body.IDs = body.IDs[:120]
	}
	ctx := r.Context()
	links := map[string]int64{}
	if rows, err := store.Pool.Query(ctx, `SELECT ref, sepidar_id FROM sepidar_links WHERE kind = 'customer' AND ref = ANY($1)`, body.IDs); err == nil {
		for rows.Next() {
			var ref string
			var sid int64
			if rows.Scan(&ref, &sid) == nil {
				links[ref] = sid
			}
		}
		rows.Close()
	}
	remOf := sepidarRemainders(ctx)
	unpaid := unpaidBySepidarCustomer(ctx)
	items := map[string]any{}
	for _, cid := range body.IDs {
		sid, ok := links[cid]
		if !ok {
			continue
		}
		rem, known := remOf[sid]
		if up := unpaid[sid]; up > rem { // the accounts do not show an invoice yet (no voucher), Sepidar's own «remaining» does
			rem, known = up, true
		}
		if !known || !crmOwnsCustomer(r, me, cid) {
			continue
		}
		items[cid] = rem
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"items": items, "currencyTitle": sepidarMoneyUnit(ctx)})
}

// ---------- customers that already exist in Sepidar ----------

func loadSepidarCustomers(ctx context.Context) []map[string]any {
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT data FROM sepidar_cache WHERE key = 'sepidarCustomers'`).Scan(&raw) != nil {
		return nil
	}
	var list []map[string]any
	_ = json.Unmarshal(raw, &list)
	return list
}

func sepidarIDOf(c map[string]any) int64 {
	n, _ := whNum(c, "id")
	return int64(n)
}

// sepidarCustomerMatches finds the customers Sepidar already has for the numbers / national codes being typed in the customer form.
// phoneKeys are the last nine digits of each number. linked tells which Sepidar customer this customer (except) is already tied to.
func sepidarCustomerMatches(r *http.Request, phoneKeys []string, nat, nid, except string) ([]jsonx.M, jsonx.M) {
	ctx := r.Context()
	list := loadSepidarCustomers(ctx)
	out := []jsonx.M{}
	var linked jsonx.M
	if len(list) == 0 {
		return out, linked
	}
	var sid int64
	hasLink := except != "" && store.Pool.QueryRow(ctx, `SELECT sepidar_id FROM sepidar_links WHERE kind = 'customer' AND ref = $1`, except).Scan(&sid) == nil
	for _, c := range list {
		id := sepidarIDOf(c)
		name := jsonx.Str(c, "name")
		if hasLink && id == sid {
			linked = jsonx.M{"sepidarId": id, "name": name, "code": jsonx.Str(c, "code")}
		}
		hit := false
		for _, p := range jsonx.Strings(c, "phones") {
			d := digitsOnly(p)
			if len(d) < 9 {
				continue
			}
			for _, k := range phoneKeys {
				if len(k) >= 9 && strings.HasSuffix(d, k) {
					hit = true
				}
			}
		}
		sn := digitsOnly(jsonx.Str(c, "nationalId"))
		if sn != "" && (sn == nat || sn == nid) {
			hit = true
		}
		if !hit || len(out) >= 5 {
			continue
		}
		m := jsonx.M{"sepidarId": id, "name": name, "code": jsonx.Str(c, "code")}
		var ref string
		if store.Pool.QueryRow(ctx, `SELECT ref FROM sepidar_links WHERE kind = 'customer' AND sepidar_id = $1 LIMIT 1`, id).Scan(&ref) == nil && ref != except {
			m["linkedCustomerId"] = ref
		}
		out = append(out, m)
	}
	return out, linked
}

// POST /api/crm/sepidar-link {customerId, sepidarId}: this customer is the one Sepidar already has under that name (sepidarId 0 removes the tie).
func crmSepidarLink(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if crmDenied(w, me) {
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	cid := jsonx.Str(body, "customerId")
	if cid == "" {
		httpx.Error(w, http.StatusBadRequest, "مشتری مشخص نیست.")
		return
	}
	if !me.IsAdmin() && !sepidarCan(me, "customerNew") && !sepidarCan(me, "customerUpdate") && !crmOwnsCustomer(r, me, cid) {
		httpx.Forbidden(w)
		return
	}
	sid, _ := whNum(body, "sepidarId")
	if sid == 0 {
		_, _ = store.Pool.Exec(ctx, `DELETE FROM sepidar_links WHERE kind = 'customer' AND ref = $1`, cid)
		httpx.OK(w)
		return
	}
	title := ""
	for _, c := range loadSepidarCustomers(ctx) {
		if sepidarIDOf(c) == int64(sid) {
			title = jsonx.Str(c, "name")
		}
	}
	if title == "" {
		httpx.Error(w, http.StatusBadRequest, "این مشتری در فهرست سپیدار پیدا نشد؛ اطلاعات سپیدار را بروز کنید.")
		return
	}
	var other string
	if store.Pool.QueryRow(ctx, `SELECT ref FROM sepidar_links WHERE kind = 'customer' AND sepidar_id = $1 AND ref <> $2 LIMIT 1`, int64(sid), cid).Scan(&other) == nil {
		httpx.Error(w, http.StatusConflict, "این مشتری سپیدار قبلاً به مشتری دیگری در هورمند وصل شده است.")
		return
	}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO sepidar_links (kind, ref, sepidar_id, data) VALUES ('customer', $1, $2, $3::jsonb)
		ON CONFLICT (kind, ref) DO UPDATE SET sepidar_id = $2, data = $3::jsonb, updated_at = now()`, cid, int64(sid), jsonx.Encode(jsonx.M{"title": title})); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "name": title})
}

// GET /api/ext/v1/sepidar/links: the customers tied by hand to a customer that Sepidar already had (the program uses them instead of creating a new one)
func extSepidarLinks(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
	rows, err := store.Pool.Query(r.Context(), `SELECT l.ref, l.sepidar_id FROM sepidar_links l JOIN crm_customers c ON c.id = l.ref WHERE l.kind = 'customer'`) // a tie to a customer that was deleted in Hoormand holds nothing
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	out := []jsonx.M{}
	for rows.Next() {
		var ref string
		var sid int64
		if rows.Scan(&ref, &sid) == nil {
			out = append(out, jsonx.M{"ref": ref, "sepidarId": sid})
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"links": out})
}

// POST /api/ext/v1/sepidar/push {cache: "invoices", items: [...]} or {links: [{kind, ref, sepidarId, number, data}]}
func extSepidarPush(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if name := jsonx.Str(body, "cache"); name != "" {
		if !sepidarCaches[name] {
			httpx.Error(w, http.StatusBadRequest, "نوع اطلاعات نامعتبر است.")
			return
		}
		items := jsonx.Arr(body, "items")
		if len(items) > 20000 {
			httpx.Error(w, http.StatusBadRequest, "حجم اطلاعات از حد مجاز بیشتر است.")
			return
		}
		if _, err := store.Pool.Exec(ctx, `INSERT INTO sepidar_cache (key, data) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET data = $2::jsonb, updated_at = now()`, name, jsonx.Encode(items)); err != nil {
			internalError(w)
			return
		}
		if name == "priceNotes" { // a price changed in Sepidar changes in the warehouse products at once
			go func() { _, _, _ = whPricesCore(context.Background(), true, false, 0) }()
		}
	}
	for _, x := range jsonx.Arr(body, "links") {
		m, _ := x.(map[string]any)
		kind, ref := jsonx.Str(m, "kind"), whText(m, "ref", 80)
		sid, okS := whNum(m, "sepidarId")
		if !jsonx.Contains([]string{"customer", "quotation", "invoice"}, kind) || ref == "" || !okS {
			continue
		}
		var num any
		if n, okN := whNum(m, "number"); okN {
			num = int64(n)
		}
		_, _ = store.Pool.Exec(ctx, `INSERT INTO sepidar_links (kind, ref, sepidar_id, number, data) VALUES ($1, $2, $3, $4, '{}'::jsonb)
			ON CONFLICT (kind, ref) DO UPDATE SET sepidar_id = $3, number = COALESCE($4, sepidar_links.number), updated_at = now()`, kind, ref, int64(sid), num)
	}
	httpx.OK(w)
}

// ---------- pairing: the program on the accounting computer gets its key by a short one-time code, so nobody copies a long key by hand ----------

const pairAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789" // no look-alike letters or digits

func pairCode() string {
	out := make([]byte, 8)
	for i := range out {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(pairAlphabet))))
		out[i] = pairAlphabet[n.Int64()]
	}
	return string(out[:4]) + "-" + string(out[4:])
}

func pairNormalize(c string) string {
	return strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(c)))
}

// POST /api/sepidar/pair (administrators): makes a code that is valid for fifteen minutes and can be used once.
func sepidarPairCreate(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarTop(me) {
		httpx.Forbidden(w)
		return
	}
	if DemoMode {
		httpx.Error(w, http.StatusForbidden, "در نسخهٔ آزمایشی اتصال ساخته نمی‌شود.")
		return
	}
	code := pairCode()
	exp := time.Now().Add(15 * time.Minute)
	d := jsonx.M{"hash": hashKey(pairNormalize(code)), "expiresAt": exp.Format(time.RFC3339), "by": me.ID(), "fails": 0}
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO settings (key, data) VALUES ('sepidarPairing', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = $1::jsonb`, jsonx.Encode(d)); err != nil {
		internalError(w)
		return
	}
	auditLine(r, me, "WARNING", "ساخت کد اتصال برنامهٔ سپیدار")
	httpx.JSON(w, http.StatusOK, map[string]any{"code": code, "expiresAt": exp.Format(time.RFC3339)})
}

// POST /api/ext/v1/pair {code, name}: the program trades the code for its key (once). Eight wrong tries burn the code.
func extPair(w http.ResponseWriter, r *http.Request) {
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	var raw []byte
	_ = store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'sepidarPairing'`).Scan(&raw)
	d := jsonx.Decode(raw)
	exp, _ := time.Parse(time.RFC3339, jsonx.Str(d, "expiresAt"))
	wrong := func() {
		fails := jsonx.Int(d, "fails") + 1
		if fails >= 8 {
			_, _ = store.Pool.Exec(ctx, `DELETE FROM settings WHERE key = 'sepidarPairing'`)
		} else if jsonx.Str(d, "hash") != "" {
			d["fails"] = fails
			_, _ = store.Pool.Exec(ctx, `UPDATE settings SET data = $1::jsonb WHERE key = 'sepidarPairing'`, jsonx.Encode(d))
		}
		httpx.Error(w, http.StatusForbidden, "کد اتصال درست نیست یا منقضی شده است؛ در هورمند کد تازه بسازید.")
	}
	if jsonx.Str(d, "hash") == "" || time.Now().After(exp) || hashKey(pairNormalize(jsonx.Str(body, "code"))) != jsonx.Str(d, "hash") {
		wrong()
		return
	}
	actAs := jsonx.Str(d, "by")
	var active string
	if store.Pool.QueryRow(ctx, `SELECT COALESCE(data->>'isActive', 'true') FROM users WHERE id = $1`, actAs).Scan(&active) != nil || active == "false" {
		httpx.Error(w, http.StatusConflict, "مدیری که کد را ساخته دیگر فعال نیست.")
		return
	}
	// the code is spent before the key is made, so two programs cannot both get one
	tag, err := store.Pool.Exec(ctx, `DELETE FROM settings WHERE key = 'sepidarPairing' AND data->>'hash' = $1`, jsonx.Str(d, "hash"))
	if err != nil || tag.RowsAffected() == 0 {
		wrong()
		return
	}
	scopes := []string{"customers.read", "deals.read", "warehouse.write", "sepidar.connect"}
	key := "hk_" + randomHex(24)
	id := "ak-" + randomHex(6)
	exp2 := time.Now().Add(3650 * 24 * time.Hour)
	if _, err := store.Pool.Exec(ctx, `INSERT INTO api_keys (id, name, key_hash, prefix, scopes, act_as, created_by, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
		id, "سپیدار", hashKey(key), key[:8], scopes, actAs, actAs, exp2); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"key": key})
}

func registerSepidar(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/sepidar/pair", auth.Require(sepidarPairCreate))
	mux.HandleFunc("POST /api/ext/v1/pair", extPair)
	mux.HandleFunc("GET /api/sepidar", auth.Require(sepidarState))
	mux.HandleFunc("POST /api/sepidar/invoices-import", auth.Require(sepidarInvoicesImport))
	mux.HandleFunc("POST /api/sepidar/jobs", auth.Require(sepidarJobCreate))
	mux.HandleFunc("POST /api/sepidar/jobs/{id}/cancel", auth.Require(sepidarJobCancel))
	mux.HandleFunc("GET /api/ext/v1/sepidar/jobs", extAuth("sepidar.connect", extSepidarJobs))
	// «I am alive» only (no job is taken): the program sends it by its own timer, so a long synchronisation can never look like a disconnection
	mux.HandleFunc("GET /api/ext/v1/sepidar/beat", extAuth("sepidar.connect", func(w http.ResponseWriter, r *http.Request, k extKey, user auth.User) {
		ver := r.URL.Query().Get("v")
		if len(ver) > 20 {
			ver = ver[:20]
		}
		sepidarBeat(r.Context(), k.Name, ver)
		httpx.OK(w)
	}))
	mux.HandleFunc("POST /api/ext/v1/sepidar/jobs/{id}/result", extAuth("sepidar.connect", extSepidarResult))
	mux.HandleFunc("POST /api/ext/v1/sepidar/push", extAuth("sepidar.connect", extSepidarPush))
	mux.HandleFunc("GET /api/ext/v1/sepidar/links", extAuth("sepidar.connect", extSepidarLinks))
	mux.HandleFunc("GET /api/ext/v1/sepidar/tool", extAuth("sepidar.connect", extSepidarTool))
	mux.HandleFunc("GET /api/ext/v1/sepidar/tool/{name}", extAuth("sepidar.connect", extSepidarToolFile))
	mux.HandleFunc("POST /api/crm/sepidar-link", auth.Require(crmSepidarLink))
	mux.HandleFunc("GET /api/sepidar/explain/{customerId}", auth.Require(sepidarExplain))
	mux.HandleFunc("GET /api/sepidar/code-check", auth.Require(sepidarCodeCheck))
	mux.HandleFunc("GET /api/sepidar/finance/{customerId}", auth.Require(sepidarFinance))
	mux.HandleFunc("POST /api/sepidar/finance-brief", auth.Require(sepidarFinanceBrief))
	mux.HandleFunc("GET /api/sepidar/debtors", auth.Require(sepidarDebtors))
	mux.HandleFunc("GET /api/sepidar/connected", auth.Require(sepidarConnected))
	mux.HandleFunc("GET /api/server-time", auth.Require(serverTime))
	mux.HandleFunc("GET /api/voip/export", auth.Require(voipExport))
	mux.HandleFunc("PUT /api/sepidar/switch", auth.Require(sepidarSetSwitch))
	mux.HandleFunc("GET /api/sepidar/tool-files", auth.Require(sepidarToolZip))
}

// GET /api/sepidar/code-check?code=11053: is there a customer with this code in the copy of Sepidar's customers that the program keeps in Hoormand?
// (the «کد مشتری در سپیدار» of a customer is typed or comes from a sheet; Sepidar itself is the only one that knows the real code)
func sepidarCodeCheck(w http.ResponseWriter, r *http.Request) {
	code := digitsOnly(r.URL.Query().Get("code"))
	list := loadSepidarCustomers(r.Context())
	if len(list) == 0 || code == "" {
		httpx.JSON(w, http.StatusOK, jsonx.M{"known": false})
		return
	}
	for _, c := range list {
		if digitsOnly(jsonx.Str(c, "code")) == code {
			httpx.JSON(w, http.StatusOK, jsonx.M{"known": true, "exists": true, "name": jsonx.Str(c, "name")})
			return
		}
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"known": true, "exists": false, "count": len(list)})
}

// GET /api/server-time: the clock of the server and the time zone it keeps (every call, file, letter and task is stamped with this clock, not with the phone system's or a browser's).
func serverTime(w http.ResponseWriter, r *http.Request) {
	loc, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		loc = time.Local
	}
	n := time.Now()
	httpx.JSON(w, http.StatusOK, jsonx.M{"iso": n.UTC().Format("2006-01-02T15:04:05.000Z"), "zone": loc.String(), "local": n.In(loc).Format("2006-01-02 15:04:05")})
}
