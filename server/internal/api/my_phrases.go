package api

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// «پاسخ‌های آماده» of a person: the sentences he wrote himself for the ready-answers box. They are his alone: kept under his own id, read and changed only by him, never shown to anybody else
// (not even to the administrators through this door).

const maxMyPhrases = 60

func myPhrasesKey(me auth.User) string { return "myphrases:" + me.ID() }

// GET /api/my/phrases
func myPhrasesGet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	var raw []byte
	_ = store.Pool.QueryRow(r.Context(), `SELECT data FROM settings WHERE key = $1`, myPhrasesKey(me)).Scan(&raw)
	list := jsonx.Strings(jsonx.Decode(raw), "phrases")
	if list == nil {
		list = []string{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"phrases": list})
}

// PUT /api/my/phrases {phrases: [...]}
func myPhrasesPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	out := []string{}
	seen := map[string]bool{}
	for _, t := range jsonx.Strings(body, "phrases") {
		t = strings.Join(strings.Fields(t), " ")
		if t == "" || utf8.RuneCountInString(t) > 200 || seen[t] {
			continue
		}
		seen[t] = true
		out = append(out, t)
		if len(out) >= maxMyPhrases {
			break
		}
	}
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO settings (key, data) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET data = $2::jsonb`, myPhrasesKey(me), jsonx.Encode(jsonx.M{"phrases": out})); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "phrases": out})
}

func registerMyPhrases(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/my/phrases", auth.Require(myPhrasesGet))
	mux.HandleFunc("PUT /api/my/phrases", auth.Require(myPhrasesPut))
}
