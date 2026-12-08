package api

import (
	"context"
	"net/http"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// A registered contract keeps its status: nobody moves it freely. The only change is «فسخ» (termination), and it needs two DIFFERENT people:
// the secretariat asks (with the reason), then the first confirmation must come from the CEO (or an administrator) and the second from
// another person of the secretariat/CEO. Only when both have confirmed does the contract become «فسخ‌شده».

func contractCEO(me auth.User) bool { return me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters") }

func contractCEOIDs(ctx context.Context, except string) []string {
	rows, err := store.Pool.Query(ctx, `SELECT id FROM users WHERE id <> $1 AND COALESCE(data->>'isActive', 'true') <> 'false' AND (data->>'canSignOfficialLetters' = 'true' OR data->>'role' = 'SUPER_ADMIN')`, except)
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

// POST /api/contracts/{id}/status {action: "request" | "approve" | "cancel", note}
func contractsStatus(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) || !(contractsSecretariat(me) || contractCEO(me)) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	action := jsonx.Str(body, "action")
	id := r.PathValue("id")
	ctx := r.Context()
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT data FROM contracts WHERE id = $1`, id).Scan(&raw) != nil {
		httpx.Error(w, http.StatusNotFound, "قرارداد پیدا نشد.")
		return
	}
	data := jsonx.Decode(raw)
	st := jsonx.Str(data, "status")
	if !contractRegistered(st) {
		httpx.Error(w, http.StatusConflict, "ابتدا قرارداد باید در دبیرخانه ثبت شود.")
		return
	}
	if st == "TERMINATED" {
		httpx.Error(w, http.StatusConflict, "این قرارداد پیش‌تر فسخ شده است.")
		return
	}
	title := clean(jsonx.Str(data, "title"), 80)
	req := jsonx.Sub(data, "terminationRequest")
	note := clean(jsonx.Str(body, "note"), 300)
	switch action {
	case "request":
		if len(req) > 0 {
			httpx.Error(w, http.StatusConflict, "درخواست فسخ از پیش ثبت شده و منتظر تأیید است.")
			return
		}
		if note == "" {
			httpx.Error(w, http.StatusBadRequest, "دلیل فسخ را بنویسید.")
			return
		}
		data["terminationRequest"] = map[string]any{"byId": me.ID(), "byName": me.Name(), "at": nowISO(), "reason": note, "approvals": []any{}}
		addContractHistory(data, me, "terminate:requested", note)
		notify.Notify(ctx, contractCEOIDs(ctx, me.ID()), notify.Note{Kind: "file", Label: "فسخ قرارداد", Title: "درخواست فسخ قرارداد «" + title + "» منتظر تأیید شماست", Body: note, Ref: jsonx.M{"type": "contract", "id": id}}, me.ID())
	case "cancel":
		if len(req) == 0 {
			httpx.Error(w, http.StatusConflict, "درخواستی برای لغو نیست.")
			return
		}
		if jsonx.Str(req, "byId") != me.ID() && !contractCEO(me) {
			httpx.Forbidden(w)
			return
		}
		delete(data, "terminationRequest")
		addContractHistory(data, me, "terminate:cancelled", note)
	case "approve":
		if len(req) == 0 {
			httpx.Error(w, http.StatusConflict, "ابتدا باید درخواست فسخ ثبت شود.")
			return
		}
		apps := jsonx.Arr(req, "approvals")
		if len(apps) == 0 {
			if !contractCEO(me) {
				httpx.Error(w, http.StatusForbidden, "تأیید اول را فقط مدیرعامل می‌دهد.")
				return
			}
		} else {
			first, _ := apps[0].(map[string]any)
			if jsonx.Str(first, "byId") == me.ID() {
				httpx.Error(w, http.StatusConflict, "تأیید دوم باید از شخص دیگری باشد.")
				return
			}
		}
		apps = append(apps, map[string]any{"byId": me.ID(), "byName": me.Name(), "at": nowISO()})
		req["approvals"] = apps
		if len(apps) >= 2 {
			delete(data, "terminationRequest")
			data["status"] = "TERMINATED"
			data["statusAt"] = nowISO()
			data["statusNote"] = jsonx.Str(req, "reason")
			addContractHistory(data, me, "status:TERMINATED", jsonx.Str(req, "reason"))
			contractPaymentsDrop(ctx, id, "") // what still waits to be paid is not reminded any more
		} else {
			data["terminationRequest"] = req
			addContractHistory(data, me, "terminate:approved1", note)
			notify.Notify(ctx, contractSecretariatIDs(ctx, me.ID()), notify.Note{Kind: "file", Label: "فسخ قرارداد", Title: "فسخ قرارداد «" + title + "» تأیید اول را گرفت؛ منتظر تأیید دوم است", Ref: jsonx.M{"type": "contract", "id": id}}, me.ID())
		}
	default:
		httpx.Error(w, http.StatusBadRequest, "درخواست نادرست است.")
		return
	}
	if _, err := store.Pool.Exec(ctx, `UPDATE contracts SET data = $2::jsonb, updated_at = now() WHERE id = $1`, id, jsonx.Encode(data)); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}
