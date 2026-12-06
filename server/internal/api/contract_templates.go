package api

import (
	"net/http"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// Contract samples («نمونه قرارداد»): the text of a contract (a title, a kind, the body) kept to start new contracts from. Everyone who works with the
// contracts can read and add samples; a sample is removed by its maker or by the secretariat. The AI writes a sample from a short demo brief in the
// usual «contracts/ai» call (mode draft); the client then saves what comes back here.

func contractTemplatesList(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	rows, err := store.Pool.Query(r.Context(), `SELECT data FROM contract_templates ORDER BY created_at DESC LIMIT 500`)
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
	httpx.JSON(w, http.StatusOK, map[string]any{"templates": out})
}

func contractTemplatesPut(w http.ResponseWriter, r *http.Request) {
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
	title := strings.TrimSpace(clean(jsonx.Str(body, "title"), 200))
	text := strings.TrimSpace(jsonx.Str(body, "body"))
	if title == "" || len([]rune(text)) < 20 {
		httpx.Error(w, http.StatusBadRequest, "عنوان و متن نمونه را بنویسید.")
		return
	}
	if len([]rune(text)) > 200000 {
		httpx.Error(w, http.StatusBadRequest, "متن نمونه خیلی بلند است.")
		return
	}
	ctx := r.Context()
	data := jsonx.M{"id": id, "title": title, "kind": clean(jsonx.Str(body, "kind"), 80), "body": text, "byAi": jsonx.Bool(body, "byAi"), "authorId": me.ID(), "authorName": me.Name(), "createdAt": nowISO()}
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT data FROM contract_templates WHERE id = $1`, id).Scan(&raw) == nil {
		prev := jsonx.Decode(raw)
		if jsonx.Str(prev, "authorId") != me.ID() && !contractsSecretariat(me) {
			httpx.Forbidden(w)
			return
		}
		data["authorId"], data["authorName"], data["createdAt"] = jsonx.Str(prev, "authorId"), jsonx.Str(prev, "authorName"), jsonx.Str(prev, "createdAt")
	}
	if _, err := store.Pool.Exec(ctx, `INSERT INTO contract_templates (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = $2::jsonb`, id, jsonx.Encode(data)); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

func contractTemplatesDelete(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	ctx := r.Context()
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT data FROM contract_templates WHERE id = $1`, id).Scan(&raw) != nil {
		httpx.OK(w)
		return
	}
	if jsonx.Str(jsonx.Decode(raw), "authorId") != me.ID() && !contractsSecretariat(me) {
		httpx.Forbidden(w)
		return
	}
	if _, err := store.Pool.Exec(ctx, `DELETE FROM contract_templates WHERE id = $1`, id); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}
