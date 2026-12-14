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
	d := jsonx.Decode(raw)
	list, hidden := jsonx.Strings(d, "phrases"), jsonx.Strings(d, "hidden")
	if list == nil {
		list = []string{}
	}
	if hidden == nil {
		hidden = []string{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"phrases": list, "hidden": hidden})
}

// PUT /api/my/phrases {phrases: [...]}
func myPhrasesPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	clean := func(in []string, max int) []string {
		out := []string{}
		seen := map[string]bool{}
		for _, t := range in {
			t = strings.Join(strings.Fields(t), " ")
			if t == "" || utf8.RuneCountInString(t) > 200 || seen[t] {
				continue
			}
			seen[t] = true
			out = append(out, t)
			if len(out) >= max {
				break
			}
		}
		return out
	}
	out := clean(jsonx.Strings(body, "phrases"), maxMyPhrases)
	hidden := clean(jsonx.Strings(body, "hidden"), 200) // suggested sentences this person took off his own list
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO settings (key, data) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET data = $2::jsonb`, myPhrasesKey(me), jsonx.Encode(jsonx.M{"phrases": out, "hidden": hidden})); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "phrases": out, "hidden": hidden})
}

func registerMyPhrases(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/my/phrases", auth.Require(myPhrasesGet))
	mux.HandleFunc("PUT /api/my/phrases", auth.Require(myPhrasesPut))
}
