package demo

import (
	"context"
	"fmt"
	"math"
	"time"

	"automation/server/internal/jsonx"
)

// addFill3 gives the demo a few ready invoices (standalone ones, like those issued with «صدور فاکتور») so the invoices list is never empty.
func addFill3(ctx context.Context, now time.Time, by map[string]account) error {
	iso := func(h int) string {
		return now.Add(-time.Duration(h) * time.Hour).UTC().Format("2006-01-02T15:04:05.000Z")
	}
	type row struct {
		t    string
		q, p float64
	}
	type inv struct {
		id, cust, custName, owner, kind, number string
		ago                                     int
		disc, tax                               float64
		paid                                    bool
		rows                                    []row
	}
	for _, x := range []inv{
		{"demo-inv1", "demo-c1", "حسین کاظمی", "demo-sales", "OFFICIAL", "1301", 50, 0, 10, true, []row{{"لایسنس سامانهٔ اتوماسیون اداری (۲۵ کاربر)", 1, 85000000}, {"راه‌اندازی و آموزش حضوری", 2, 6000000}}},
		{"demo-inv2", "demo-c2", "نرگس موسوی", "demo-sales", "UNOFFICIAL", "1302", 30, 5, 0, false, []row{{"ماژول انبار و فروش", 1, 32000000}, {"پشتیبانی سالانه", 1, 9000000}}},
		{"demo-inv3", "demo-c1", "حسین کاظمی", "demo-sales2", "OFFICIAL", "1303", 8, 0, 10, false, []row{{"ماژول ارتباط با سپیدار", 1, 24000000}, {"پیامک اعتباری (۵۰۰۰ عدد)", 1, 2500000}}},
	} {
		sub := 0.0
		items := []any{}
		for i, r := range x.rows {
			items = append(items, jsonx.M{"id": fmt.Sprintf("r-%s-%d", x.id, i), "title": r.t, "qty": r.q, "unitPrice": r.p, "unit": "عدد"})
			sub += r.q * r.p
		}
		after := sub - math.Floor(sub*x.disc/100+0.5)
		amount := after + math.Floor(after*x.tax/100+0.5)
		owner := x.owner
		if _, ok := by[owner]; !ok {
			owner = "demo-sales"
		}
		doc := jsonx.M{"id": x.id, "standalone": true, "title": "فاکتور مستقل", "customerId": x.cust, "customerName": x.custName, "stage": "WON",
			"createdAt": iso(x.ago * 24), "updatedAt": iso(x.ago * 24), "closedAt": iso(x.ago * 24), "ownerId": owner, "ownerName": by[owner].Name, "createdById": owner, "createdByName": by[owner].Name,
			"items": items, "discountPercent": x.disc, "taxPercent": x.tax, "amount": amount, "proformaAt": iso(x.ago * 24)[:10], "proformaFields": jsonx.M{}, "notes": "",
			"invoice": jsonx.M{"number": x.number, "kind": x.kind, "status": "issued", "issuedAt": iso(x.ago * 24), "issuedById": owner, "issuedByName": by[owner].Name, "paid": x.paid, "note": "", "settlement": "CREDIT"}}
		if err := exec(ctx, `INSERT INTO crm_deals (id, customer_id, owner_id, data) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (id) DO NOTHING`, x.id, x.cust, owner, jsonx.Encode(doc)); err != nil {
			return err
		}
	}
	return nil
}
