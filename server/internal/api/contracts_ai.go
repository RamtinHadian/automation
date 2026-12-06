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

// The AI helper of the contracts: it writes a first draft from a short brief, checks a written contract (risks, what is missing, what is unclear)
// and rewrites a part of the text in a firmer, clearer wording. It uses the AI service of the support settings, like the minutes. The person reads and
// edits what comes back before keeping it; nothing is saved here, and it is only a help for the writer: a lawyer should read an important contract.

const contractDraftPrompt = `تو دستیار حقوقی و منشی قراردادنویسی یک شرکت ایرانی هستی. از روی خلاصهٔ مشخصات زیر، متن کامل یک قرارداد فارسی بنویس که مطابق قراردادهای رایج اداری و بازرگانی ایران باشد.
قواعد:
- زبان رسمی، روشن و بدون ابهام؛ هر بند در یک «ماده» با شمارهٔ فارسی («ماده ۱ – موضوع قرارداد»).
- ساختار: عنوان، مشخصات طرفین، موضوع، مدت، مبلغ و نحوهٔ پرداخت، تعهدات هر طرف، تحویل و پذیرش (اگر مناسب است)، ضمانت و جریمهٔ تأخیر، محرمانگی، فسخ، حل اختلاف، قوهٔ قاهره، تغییرات و الحاقیه، تعداد نسخه‌ها و اعتبار، و محل امضا.
- فقط از اطلاعاتی که داده شده استفاده کن. اطلاعاتی که داده نشده (مثل نشانی، شمارهٔ ثبت یا مبلغ) را با «……» خالی بگذار و هیچ عدد یا نامی از خودت نساز.
- مبلغ‌ها را همان‌طور که داده شده و با ارقام فارسی بنویس.
- در ماده‌های مربوط به قانون، به «قوانین جمهوری اسلامی ایران» ارجاع بده؛ شمارهٔ ماده یا مادهٔ قانون مشخصی را نیاور مگر کاملاً مطمئن باشی.
خروجی فقط یک JSON معتبر باشد، بدون هیچ متن اضافه:
{"title":"عنوان قرارداد","body":"متن کامل قرارداد با ماده‌ها، هر ماده در بندهای جدا و خط خالی بین ماده‌ها","check":["نکته‌ای که نویسنده باید قبل از امضا بررسی یا پر کند"]}`

const contractReviewPrompt = `تو مشاور حقوقی دقیق یک شرکت ایرانی هستی. متن قرارداد زیر را بخوان و از دید «طرف ما» (همان شرکت نویسنده) بررسی کن: ریسک‌ها، بندهای مبهم یا یک‌طرفه، موارد ناقص و پیشنهاد اصلاح.
قواعد: صادق و دقیق باش؛ چیزی را که در متن نیست اختراع نکن؛ هر مورد را کوتاه و عملی بنویس؛ اگر چیزی را نمی‌توانی مطمئن بگویی بنویس «بهتر است وکیل بررسی کند». حداکثر ۱۲ مورد برای ریسک‌ها.
خروجی فقط یک JSON معتبر باشد، بدون هیچ متن اضافه:
{"summary":"خلاصهٔ دو سه جمله‌ای از قرارداد و ارزیابی کلی","risks":[{"level":"high|medium|low","where":"شمارهٔ ماده یا بند (اگر روشن است)","text":"مشکل","suggestion":"متن یا راه پیشنهادی برای اصلاح"}],"missing":["بند یا اطلاعاتی که نیست و بهتر است باشد"]}`

const contractImprovePrompt = `تو ویراستار حقوقی قراردادهای فارسی هستی. «متن» زیر بخشی از یک قرارداد است. آن را طبق «دستور» بازنویسی کن: روشن‌تر، دقیق‌تر و رسمی‌تر، بدون تغییر در مفهوم و بدون اضافه کردن اطلاعات یا اعداد تازه. شمارهٔ ماده‌ها را نگه دار.
خروجی فقط متن بازنویسی‌شده باشد، بدون توضیح و بدون علامت‌گذاری اضافه.`

// POST /api/contracts/ai  {mode: "draft" | "review" | "improve", ...}
func contractsAi(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !contractsAllowed(me) {
		httpx.Forbidden(w)
		return
	}
	if aiDenied(w, me, "ai.contracts") {
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	s := supportSettings(r.Context())
	key, model := jsonx.Str(s, "aiKey"), jsonx.Str(s, "aiModel")
	if key == "" || model == "" {
		httpx.Error(w, http.StatusBadRequest, "هوش مصنوعی هنوز راه‌اندازی نشده است. مدیر سیستم کلید API و نام مدل را در تنظیمات سامانه، بخش «هوش مصنوعی» وارد کند.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 150*time.Second)
	defer cancel()
	switch jsonx.Str(body, "mode") {
	case "review":
		text := strings.TrimSpace(jsonx.Str(body, "text"))
		if len([]rune(text)) < 80 {
			httpx.Error(w, http.StatusBadRequest, "متن قرارداد برای بررسی خیلی کوتاه است.")
			return
		}
		if len([]rune(text)) > 40000 {
			httpx.Error(w, http.StatusBadRequest, "متن قرارداد بیش از ۴۰ هزار نویسه است؛ آن را در چند بخش بررسی کنید.")
			return
		}
		out, err := aiChatOpts(ctx, key, model, []aiMsg{
			{Role: "system", Content: contractReviewPrompt},
			{Role: "user", Content: "نوع قرارداد: " + clean(jsonx.Str(body, "kind"), 80) + "\nنام ما: " + clean(jsonx.Str(body, "ourName"), 120) + "\nطرف قرارداد: " + clean(jsonx.Str(body, "partyName"), 120) + "\n\nمتن قرارداد:\n" + text},
		}, 4500, 140*time.Second)
		if err != nil {
			httpx.Error(w, http.StatusBadGateway, "بررسی قرارداد انجام نشد: "+err.Error())
			return
		}
		res := parseLooseJSON(out)
		if res == nil {
			httpx.Error(w, http.StatusBadGateway, "پاسخ هوش مصنوعی قابل خواندن نبود؛ دوباره امتحان کنید.")
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{"review": res})
	case "improve":
		text := strings.TrimSpace(jsonx.Str(body, "text"))
		if len([]rune(text)) < 10 || len([]rune(text)) > 12000 {
			httpx.Error(w, http.StatusBadRequest, "متنی را که می‌خواهید بازنویسی شود انتخاب کنید (حداکثر ۱۲ هزار نویسه).")
			return
		}
		inst := clean(jsonx.Str(body, "instruction"), 300)
		if inst == "" {
			inst = "روان‌تر و رسمی‌تر و روشن‌تر"
		}
		out, err := aiChatOpts(ctx, key, model, []aiMsg{
			{Role: "system", Content: contractImprovePrompt},
			{Role: "user", Content: "دستور: " + inst + "\n\nمتن:\n" + text},
		}, 4000, 120*time.Second)
		if err != nil {
			httpx.Error(w, http.StatusBadGateway, "بازنویسی انجام نشد: "+err.Error())
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{"text": strings.TrimSpace(out)})
	default: // draft
		brief := []string{}
		for _, f := range []struct{ k, l string }{
			{"kind", "نوع قرارداد"}, {"ourName", "نام ما (شرکت)"}, {"partyName", "طرف قرارداد"}, {"partyContact", "مشخصات و نشانی طرف قرارداد"}, {"subject", "موضوع قرارداد"},
			{"amount", "مبلغ"}, {"duration", "مدت یا تاریخ شروع و پایان"}, {"payment", "نحوهٔ پرداخت"}, {"terms", "شرایط و نکته‌های خاص"},
		} {
			if v := strings.TrimSpace(jsonx.Str(body, f.k)); v != "" {
				brief = append(brief, f.l+": "+clean(v, 1500))
			}
		}
		if len(brief) < 2 {
			httpx.Error(w, http.StatusBadRequest, "برای نوشتن پیش‌نویس، دست‌کم نوع قرارداد و موضوع را بنویسید.")
			return
		}
		out, err := aiChatOpts(ctx, key, model, []aiMsg{
			{Role: "system", Content: contractDraftPrompt},
			{Role: "user", Content: strings.Join(brief, "\n")},
		}, 6000, 140*time.Second)
		if err != nil {
			httpx.Error(w, http.StatusBadGateway, "نوشتن پیش‌نویس انجام نشد: "+err.Error())
			return
		}
		draft := parseLooseJSON(out)
		if draft == nil || strings.TrimSpace(jsonx.Str(draft, "body")) == "" {
			httpx.Error(w, http.StatusBadGateway, "پاسخ هوش مصنوعی قابل خواندن نبود؛ دوباره امتحان کنید.")
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{"draft": draft})
	}
}
