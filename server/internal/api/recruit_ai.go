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

const recruitAiPrompt = `تو کارشناس منابع انسانی یک شرکت ایرانی هستی و متن آگهی استخدام می‌نویسی. فقط به فارسی روان، محترمانه و دقیق بنویس و چیزی از خودت دربارهٔ حقوق یا وعده‌های قطعی نساز.
خروجی فقط یک JSON معتبر باشد، بدون هیچ متن یا علامت اضافه:
{"description":"شرح شغل در چند بند کوتاه","requirements":"شرایط و مهارت‌های لازم، هر مورد در یک خط","benefits":"مزایا و امکانات (فقط آنچه مدیر گفته یا کلی و محتاطانه)، هر مورد در یک خط"}
اگر مدیر توضیحی داده، همان را مبنا بگیر.`

// POST /api/recruit/ai-job {title, department, type, location, note}: the AI drafts the job text (description, requirements, benefits); nothing is saved here.
func recruitAiJob(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !recruitManager(me) {
		httpx.Forbidden(w)
		return
	}
	if aiDenied(w, me, "ai.recruit") {
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	title := strings.TrimSpace(clean(jsonx.Str(body, "title"), 120))
	if title == "" {
		httpx.Error(w, http.StatusBadRequest, "اول عنوان شغل را بنویسید.")
		return
	}
	key, model := aiPick(supportSettings(r.Context()), "recruit")
	if key == "" || model == "" {
		httpx.Error(w, http.StatusBadRequest, "هوش مصنوعی هنوز راه‌اندازی نشده است. مدیر سیستم کلید API و نام مدل را در تنظیمات سامانه، بخش «هوش مصنوعی» وارد کند.")
		return
	}
	brief := "عنوان شغل: " + title
	for k, l := range map[string]string{"department": "واحد", "type": "نوع همکاری", "location": "محل کار", "note": "توضیح مدیر"} {
		if v := clean(jsonx.Str(body, k), 600); v != "" {
			brief += "\n" + l + ": " + v
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
	defer cancel()
	out, err := aiChatOpts(ctx, key, model, []aiMsg{{Role: "system", Content: recruitAiPrompt}, {Role: "user", Content: brief}}, 2500, 90*time.Second)
	if err != nil {
		httpx.Error(w, http.StatusBadGateway, "نوشتن متن انجام نشد: "+err.Error())
		return
	}
	res := parseLooseJSON(out)
	d, q, b := clean(jsonx.Str(res, "description"), 4000), clean(jsonx.Str(res, "requirements"), 4000), clean(jsonx.Str(res, "benefits"), 4000)
	if d == "" && q == "" && b == "" {
		httpx.Error(w, http.StatusBadGateway, "پاسخ هوش مصنوعی قابل خواندن نبود؛ دوباره امتحان کنید.")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"description": d, "requirements": q, "benefits": b})
}
