package api

import (
	"net/http"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// POST /api/sepidar/invoices-import {rows: [{number, date, customer, price, discount, tax, net, description}]}
// Sales invoices read from an Excel file that Sepidar exported (the older years the web service does not give). They are kept apart from the copy the program
// refreshes («invoices») in the cache «invoicesExcel», so the refresh never wipes them; a row with the same number is replaced. Only the top admin and the CEO.
func sepidarInvoicesImport(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !sepidarTop(me) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	in := jsonx.Arr(body, "rows")
	if len(in) == 0 || len(in) > 5000 {
		httpx.Error(w, http.StatusBadRequest, "فایل خالی است یا بیش از ۵۰۰۰ فاکتور دارد.")
		return
	}
	ctx := r.Context()
	old, _ := cacheItems(ctx, "invoicesExcel")
	byNum := map[string]map[string]any{}
	order := []string{}
	for _, m := range old {
		k := strings.TrimSpace(strAny(m["Number"]))
		if _, has := byNum[k]; !has {
			order = append(order, k)
		}
		byNum[k] = m
	}
	added, updated := 0, 0
	for _, x := range in {
		m, _ := x.(map[string]any)
		num := strings.TrimSpace(whText(m, "number", 40))
		date := whText(m, "date", 10)
		if num == "" || date == "" {
			continue
		}
		price, discount, tax, net := jsonx.Num(m["price"]), jsonx.Num(m["discount"]), jsonx.Num(m["tax"]), jsonx.Num(m["net"])
		if net == 0 {
			net = price - discount + tax
		}
		row := map[string]any{"InvoiceID": "x" + num, "Number": num, "Date": date, "CustomerName": whText(m, "customer", 200), "Price": price, "Discount": discount, "Tax": tax, "NetPrice": net, "Description": whText(m, "description", 400), "FromExcel": true}
		if _, has := byNum[num]; has {
			updated++
		} else {
			added++
			order = append(order, num)
		}
		byNum[num] = row
	}
	out := make([]any, 0, len(order))
	for _, k := range order {
		out = append(out, byNum[k])
	}
	if len(out) > 20000 {
		httpx.Error(w, http.StatusBadRequest, "تعداد فاکتورهای واردشده از حد مجاز بیشتر است.")
		return
	}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO sepidar_cache (key, data) VALUES ('invoicesExcel', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = $1::jsonb, updated_at = now()`, jsonx.Encode(out)); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, jsonx.M{"added": added, "updated": updated})
}
