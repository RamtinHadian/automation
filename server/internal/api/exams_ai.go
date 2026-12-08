package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
)

const examAiPrompt = `تو روان‌شناس سازمانی و کارشناس منابع انسانی هستی و برای مدیر یک شرکت ایرانی سؤال‌های آزمون پرسنل می‌نویسی. فقط به فارسی روان و محترمانه بنویس.
سؤال‌ها باید با موضوع و مخاطب خواسته‌شده بخواند، دقیق و بدون ابهام باشد و هیچ سؤال تکراری نباشد. برای سؤال‌های تک‌پاسخ و چندپاسخ ۳ تا ۵ گزینه بنویس و گزینهٔ درست را با correct:true مشخص کن (تک‌پاسخ دقیقاً یکی). برای تست هوش و منطق فقط سؤال‌هایی بنویس که پاسخ درست روشن و قطعی دارند و پاسخ را خودت یک بار بررسی کن.
اگر موضوع شخصی یا سلامت (مثلاً بانوان یا تشخیص بیماری) است: سؤال‌ها را مؤدبانه، غیرتشخیصی و غیرقضاوتی بنویس، چیزی نپرس که فرد را شرمنده کند، تشخیص پزشکی نده، و آن‌ها را از نوع SCALE یا تک‌پاسخ بدون گزینهٔ درست (بدون correct) بنویس تا نمره نداشته باشند. در این حالت sensitive را true بگذار.
خروجی فقط یک JSON معتبر باشد، بدون هیچ متن یا علامت اضافه:
{"questions":[{"text":"...","type":"SINGLE"|"MULTI"|"TEXT"|"SCALE","options":[{"text":"...","correct":true|false}],"points":1,"category":"دستهٔ کوتاه","sensitive":false}]}
برای TEXT و SCALE فیلد options را نگذار. همهٔ عددها لاتین باشند.`

// POST /api/exams/ai-questions {topic, count, audience, kinds, level, note}: the AI writes questions for the manager to look at; nothing is saved here.
func examAiQuestions(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !examManager(me) {
		httpx.Forbidden(w)
		return
	}
	if aiDenied(w, me, "ai.exams") {
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	topic := strings.TrimSpace(clean(jsonx.Str(body, "topic"), 400))
	if topic == "" {
		httpx.Error(w, http.StatusBadRequest, "موضوع آزمون را بنویسید.")
		return
	}
	count := jsonx.Int(body, "count")
	if count < 1 {
		count = 10
	}
	if count > 30 {
		count = 30
	}
	s := supportSettings(r.Context())
	key, model := aiPick(s, "exams")
	if key == "" || model == "" {
		httpx.Error(w, http.StatusBadRequest, "هوش مصنوعی هنوز راه‌اندازی نشده است. مدیر سیستم کلید API و نام مدل را در تنظیمات سامانه، بخش «هوش مصنوعی» وارد کند.")
		return
	}
	aud := map[string]string{"F": "فقط برای خانم‌ها", "M": "فقط برای آقایان"}[jsonx.Str(body, "audience")]
	if aud == "" {
		aud = "برای همهٔ پرسنل"
	}
	brief := "موضوع: " + topic + "\nتعداد سؤال: " + itoa(count) + "\nمخاطب: " + aud
	if v := clean(jsonx.Str(body, "kinds"), 200); v != "" {
		brief += "\nنوع سؤال‌ها: " + v
	}
	if v := clean(jsonx.Str(body, "level"), 60); v != "" {
		brief += "\nسطح دشواری: " + v
	}
	if v := clean(jsonx.Str(body, "note"), 600); v != "" {
		brief += "\nتوضیح مدیر: " + v
	}
	ctx, cancel := context.WithTimeout(r.Context(), 150*time.Second)
	defer cancel()
	out, err := aiChatOpts(ctx, key, model, []aiMsg{{Role: "system", Content: examAiPrompt}, {Role: "user", Content: brief}}, 6000, 140*time.Second)
	if err != nil {
		httpx.Error(w, http.StatusBadGateway, "ساخت سؤال انجام نشد: "+err.Error())
		return
	}
	res := parseLooseJSON(out)
	list := jsonx.Arr(res, "questions")
	clean2 := []any{}
	for _, v := range list {
		q, ok := v.(map[string]any)
		if !ok {
			continue
		}
		t := strings.TrimSpace(jsonx.Str(q, "text"))
		typ := jsonx.Str(q, "type")
		if t == "" || !examTypes[typ] {
			continue
		}
		item := map[string]any{"text": t, "type": typ, "points": 1, "category": clean(jsonx.Str(q, "category"), 40), "sensitive": jsonx.Bool(q, "sensitive")}
		if typ == "SINGLE" || typ == "MULTI" {
			opts := []any{}
			for _, ov := range jsonx.Arr(q, "options") {
				if o, ok := ov.(map[string]any); ok && strings.TrimSpace(jsonx.Str(o, "text")) != "" {
					opts = append(opts, map[string]any{"text": strings.TrimSpace(jsonx.Str(o, "text")), "correct": jsonx.Bool(o, "correct")})
				}
			}
			if len(opts) < 2 {
				continue
			}
			item["options"] = opts
		}
		clean2 = append(clean2, item)
	}
	if len(clean2) == 0 {
		httpx.Error(w, http.StatusBadGateway, "پاسخ هوش مصنوعی قابل خواندن نبود؛ دوباره امتحان کنید.")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"questions": clean2})
}
