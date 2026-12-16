package api

import (
	"net/url"
	"strings"

	"automation/server/internal/jsonx"
)

// AI tools and routes. The console can define several AI tools (a name, the service address, the model and a key: togpt, OpenAI, OpenRouter, Gemini,
// DeepSeek, any service with an OpenAI-style «/chat/completions»), and say for EACH place where the AI is used («letters», «contracts», «funnel» …)
// which tool answers. A place with no choice uses the main tool (the old single key and model of the settings).
// The service address travels together with the key inside one string (key + aiSep + address) so the long list of call sites did not need a new argument.

const aiSep = "\x1f"

// aiPlaces are the ids of the places; the console shows them in this order (see AiSettingsCard.tsx)
var aiPlaces = []string{"paraph", "letters", "minutes", "contracts", "calls", "customer", "product", "funnel", "reports", "daily", "support", "incoming"}

func aiSplitKey(k string) (key, base string) {
	if i := strings.Index(k, aiSep); i >= 0 {
		return k[:i], k[i+1:]
	}
	return k, ""
}

// aiPick returns the key and model that answer a place: the tool chosen for it, or the main tool
func aiPick(s jsonx.M, place string) (key, model string) {
	if id := jsonx.Str(jsonx.Sub(s, "aiRoutes"), place); id != "" {
		for _, v := range jsonx.Arr(s, "aiTools") {
			t, ok := v.(map[string]any)
			if !ok || jsonx.Str(t, "id") != id {
				continue
			}
			k, m := jsonx.Str(t, "key"), jsonx.Str(t, "model")
			if k == "" || m == "" {
				break // a tool that is not complete falls back to the main one
			}
			if base := strings.TrimRight(jsonx.Str(t, "baseUrl"), "/"); base != "" && base != aiBaseURL {
				k += aiSep + base
			}
			return k, m
		}
	}
	return jsonx.Str(s, "aiKey"), jsonx.Str(s, "aiModel")
}

// aiToolByID finds one defined tool (for the test button)
func aiToolByID(s jsonx.M, id string) (key, model string, ok bool) {
	for _, v := range jsonx.Arr(s, "aiTools") {
		if t, is := v.(map[string]any); is && jsonx.Str(t, "id") == id {
			k, m := jsonx.Str(t, "key"), jsonx.Str(t, "model")
			if k == "" || m == "" {
				return "", "", false
			}
			if base := strings.TrimRight(jsonx.Str(t, "baseUrl"), "/"); base != "" && base != aiBaseURL {
				k += aiSep + base
			}
			return k, m, true
		}
	}
	return "", "", false
}

// publicAiTools is what the browser gets: the key itself never leaves the server
func publicAiTools(s jsonx.M) []any {
	out := []any{}
	for _, v := range jsonx.Arr(s, "aiTools") {
		if t, ok := v.(map[string]any); ok {
			out = append(out, map[string]any{"id": jsonx.Str(t, "id"), "name": jsonx.Str(t, "name"), "baseUrl": jsonx.Str(t, "baseUrl"), "model": jsonx.Str(t, "model"), "keySet": jsonx.Str(t, "key") != ""})
		}
	}
	return out
}

// mergeAiTools turns what the browser sent into the stored list (an empty key keeps the old one of the same tool); it returns an error text when something is wrong
func mergeAiTools(old jsonx.M, sent []any) ([]any, string) {
	if len(sent) > 12 {
		return nil, "حداکثر ۱۲ ابزار هوش مصنوعی."
	}
	oldKeys := map[string]string{}
	for _, v := range jsonx.Arr(old, "aiTools") {
		if t, ok := v.(map[string]any); ok {
			oldKeys[jsonx.Str(t, "id")] = jsonx.Str(t, "key")
		}
	}
	out := []any{}
	seen := map[string]bool{}
	for _, v := range sent {
		t, ok := v.(map[string]any)
		if !ok {
			continue
		}
		id := strings.TrimSpace(jsonx.Str(t, "id"))
		if id == "" || len(id) > 40 || seen[id] || strings.ContainsAny(id, " \r\n\t\x1f") {
			return nil, "شناسهٔ ابزار هوش مصنوعی نامعتبر است."
		}
		seen[id] = true
		base := strings.TrimRight(strings.TrimSpace(jsonx.Str(t, "baseUrl")), "/")
		if base != "" {
			u, err := url.Parse(base)
			if err != nil || u.Scheme != "https" || u.Host == "" || strings.ContainsAny(base, " \r\n\t\x1f") {
				return nil, "نشانی سرویس باید با https:// شروع شود (مثلاً https://api.openai.com/v1)."
			}
		}
		key := strings.TrimSpace(jsonx.Str(t, "key"))
		if key == "" {
			key = oldKeys[id]
		}
		if len(key) > 300 || strings.ContainsAny(key, " \r\n\t\x1f") {
			return nil, "کلید API نامعتبر است."
		}
		out = append(out, map[string]any{"id": id, "name": clean(jsonx.Str(t, "name"), 60), "baseUrl": base, "model": clean(jsonx.Str(t, "model"), 80), "key": key})
	}
	return out, ""
}

func mergeAiRoutes(tools []any, sent jsonx.M) jsonx.M {
	ids := map[string]bool{}
	for _, v := range tools {
		if t, ok := v.(map[string]any); ok {
			ids[jsonx.Str(t, "id")] = true
		}
	}
	out := jsonx.M{}
	for _, p := range aiPlaces {
		if id := jsonx.Str(sent, p); id != "" && ids[id] {
			out[p] = id
		}
	}
	return out
}
