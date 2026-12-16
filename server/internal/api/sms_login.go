package api

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/binary"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jalali"
	"automation/server/internal/jsonx"
	"automation/server/internal/sms"
	"automation/server/internal/store"
)

// Sign-in with an SMS code (second step after the password) and «forgot the password» for administrators.
//
//   - The switch is `smsLogin` in the system settings: "" / "off", "admins" (only administrators) or "all". It does nothing for a person who has no
//     mobile number in the user card, or while the SMS panel is not set up, so nobody is locked out by a missing number. A person who uses the
//     authenticator app (two-step sign-in) keeps that one; the SMS step is for those who have not switched it on.
//   - Emergency: starting the server with SMS_LOGIN_OFF=1 skips the SMS step (the panel may be out of credit while the administrator needs in).
//   - «Forgot the password» exists only for administrators and only on the administration page: a 6-digit code goes to the administrator's own
//     mobile (valid 10 minutes, 5 tries, once), and with it a new password is set. The answer never tells whether the name exists.

type smsCode struct {
	hash  string
	until time.Time
	tries int
}

var (
	smsMu    sync.Mutex
	smsCodes = map[string]*smsCode{}
)

func newSmsCode(key string, ttl time.Duration) string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	code := fmt.Sprintf("%06d", binary.BigEndian.Uint32(b)%1000000)
	smsMu.Lock()
	defer smsMu.Unlock()
	for k, v := range smsCodes {
		if time.Now().After(v.until) {
			delete(smsCodes, k)
		}
	}
	smsCodes[key] = &smsCode{hash: auth.PortalHash(key, code), until: time.Now().Add(ttl)}
	return code
}

// checkSmsCode: right code → true and the code is spent; every try counts (5 at most per code).
func checkSmsCode(key, code string) bool {
	code = strings.TrimSpace(faDigits.Replace(code))
	smsMu.Lock()
	defer smsMu.Unlock()
	c := smsCodes[key]
	if c == nil || time.Now().After(c.until) || code == "" {
		return false
	}
	c.tries++
	if c.tries > 5 {
		delete(smsCodes, key)
		return false
	}
	if subtle.ConstantTimeCompare([]byte(c.hash), []byte(auth.PortalHash(key, code))) != 1 {
		return false
	}
	delete(smsCodes, key)
	return true
}

func userMobile(m jsonx.M) string {
	k := phoneKey(jsonx.Str(m, "mobile"))
	if len(k) != 10 || k[0] != '9' {
		return ""
	}
	return "0" + k
}

func maskMobile(mob string) string {
	if len(mob) < 11 {
		return ""
	}
	return mob[:4] + "***" + mob[7:]
}

func smsReady(ctx context.Context) bool {
	c := sms.Load(ctx)
	return c.Enabled && c.APIKey != ""
}

// the hook the sign-in calls after the password was right
func smsLoginStep(ctx context.Context, u auth.User, code, ip string) (required, ok bool, msg string) {
	if os.Getenv("SMS_LOGIN_OFF") == "1" || DemoMode {
		return false, true, ""
	}
	mode := jsonx.Str(mainSettings(ctx), "smsLogin")
	// switched on by the console for this kind of person, or by the person himself in his own panel (after confirming his number)
	if mode != "all" && !(mode == "admins" && u.IsAdmin()) && !jsonx.Bool(u.M, "smsLogin") {
		return false, true, ""
	}
	mob := userMobile(u.M)
	if mob == "" || !smsReady(ctx) {
		return false, true, ""
	}
	key := "login:" + u.ID()
	if strings.TrimSpace(code) != "" {
		if checkSmsCode(key, code) {
			return true, true, ""
		}
		return true, false, "کد پیامکی نادرست است یا منقضی شده. دوباره وارد شوید تا کد تازه بفرستیم."
	}
	if !allow("sl:"+u.ID(), 5, 10*time.Minute) || !allow("sl-ip:"+ip, 15, 10*time.Minute) {
		return true, false, "درخواست کد پیامکی زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید."
	}
	c := newSmsCode(key, 5*time.Minute)
	if _, err := sms.SendTemplateAndLog(ctx, "ورود به سامانه", mob, "login_code", map[string]string{"number": c, "name": u.Name(), "company": sms.Company(ctx)}); err != nil {
		return true, false, "ارسال کد پیامکی انجام نشد: " + err.Error() + " (از مدیر سیستم بخواهید «قالب hmlogincode» را در پنل کاوه‌نگار ثبت کند یا ورود با پیامک را خاموش کند.)"
	}
	return true, false, auth.SmsRequiredPrefix + " کد پیامکی به شمارهٔ " + maskMobile(mob) + " فرستاده شد."
}

func adminByName(ctx context.Context, identifier string) (id string, m jsonx.M, ok bool) {
	identifier = strings.ToLower(strings.TrimSpace(identifier))
	if identifier == "" || len(identifier) > 200 {
		return "", nil, false
	}
	var email string
	var raw []byte
	if store.Pool.QueryRow(ctx, `SELECT id, email, data FROM users WHERE lower(email) = $1 OR lower(id) = $1 OR lower(data->>'fullName') = $1 LIMIT 1`, identifier).Scan(&id, &email, &raw) != nil {
		return "", nil, false
	}
	m = jsonx.Decode(raw)
	if jsonx.Str(m, "role") != "SUPER_ADMIN" || !jsonx.Bool(m, "isActive") {
		return "", nil, false
	}
	m["email"] = email
	return id, m, true
}

// POST /api/auth/admin-forgot {identifier}
func adminForgot(w http.ResponseWriter, r *http.Request) {
	if DemoMode {
		httpx.Error(w, http.StatusForbidden, "در نسخهٔ نمایشی رمز مدیر عوض نمی‌شود.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	ip := httpx.ClientIP(r)
	if !allow("af-ip:"+ip, 6, 10*time.Minute) {
		httpx.Error(w, http.StatusTooManyRequests, "درخواست زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید.")
		return
	}
	same := func() {
		httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "message": "اگر این نام کاربری یک مدیر باشد و شمارهٔ موبایلش در سامانه ثبت شده باشد، کد پیامکی فرستاده شد. کد ۱۰ دقیقه معتبر است."})
	}
	id, m, found := adminByName(r.Context(), jsonx.Str(body, "identifier"))
	if !found {
		same()
		return
	}
	mob := userMobile(m)
	if mob == "" || !smsReady(r.Context()) {
		same()
		return
	}
	if !allow("af:"+id, 3, 10*time.Minute) || !allow("af-day:"+id, 8, 24*time.Hour) {
		same()
		return
	}
	c := newSmsCode("reset:"+id, 10*time.Minute)
	if _, err := sms.SendTemplateAndLog(r.Context(), "بازیابی رمز مدیر", mob, "login_code", map[string]string{"number": c, "name": jsonx.Str(m, "fullName"), "company": sms.Company(r.Context())}); err != nil {
		httpx.Error(w, http.StatusBadGateway, "ارسال کد پیامکی انجام نشد: "+err.Error()+" (قالب «hmlogincode» باید در پنل کاوه‌نگار ثبت و تأیید شده باشد.)")
		return
	}
	adminAudit(r, jsonx.Str(m, "email"), "درخواست کد پیامکی برای فراموشی رمز مدیر")
	same()
}

// POST /api/auth/admin-verify {identifier, code}: the SMS code was right → a one-time token for the «new password» page (10 minutes)
func adminVerify(w http.ResponseWriter, r *http.Request) {
	if DemoMode {
		httpx.Error(w, http.StatusForbidden, "در نسخهٔ نمایشی رمز مدیر عوض نمی‌شود.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	if !allow("av-ip:"+httpx.ClientIP(r), 12, 10*time.Minute) {
		httpx.Error(w, http.StatusTooManyRequests, "درخواست زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید.")
		return
	}
	id, _, found := adminByName(r.Context(), jsonx.Str(body, "identifier"))
	if !found || !checkSmsCode("reset:"+id, jsonx.Str(body, "code")) {
		httpx.Error(w, http.StatusUnauthorized, "کد پیامکی نادرست است یا منقضی شده. دوباره «فراموشی رمز» را بزنید.")
		return
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	token := fmt.Sprintf("%x", b)
	smsMu.Lock()
	smsCodes["rt:"+id] = &smsCode{hash: auth.PortalHash("rt:"+id, token), until: time.Now().Add(10 * time.Minute)}
	smsMu.Unlock()
	httpx.JSON(w, http.StatusOK, map[string]any{"token": token})
}

// the rule for the new password of an administrator: at least 8 characters with a digit, a small and a capital letter
func adminPasswordRule(pw string) string {
	var digit, lower, upper bool
	for _, c := range pw {
		switch {
		case c >= '0' && c <= '9':
			digit = true
		case c >= 'a' && c <= 'z':
			lower = true
		case c >= 'A' && c <= 'Z':
			upper = true
		}
	}
	if len([]rune(pw)) < 8 || !digit || !lower || !upper {
		return "رمز باید دست‌کم ۸ نویسه باشد و هم عدد، هم حرف انگلیسی کوچک و هم حرف انگلیسی بزرگ داشته باشد."
	}
	return ""
}

// POST /api/auth/admin-reset {identifier, token, newPassword, newPassword2}
func adminReset(w http.ResponseWriter, r *http.Request) {
	if DemoMode {
		httpx.Error(w, http.StatusForbidden, "در نسخهٔ نمایشی رمز مدیر عوض نمی‌شود.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	if !allow("ar-ip:"+httpx.ClientIP(r), 12, 10*time.Minute) {
		httpx.Error(w, http.StatusTooManyRequests, "درخواست زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید.")
		return
	}
	id, m, found := adminByName(r.Context(), jsonx.Str(body, "identifier"))
	if !found {
		httpx.Error(w, http.StatusUnauthorized, "زمان تغییر رمز تمام شده است؛ دوباره «فراموشی رمز» را بزنید.")
		return
	}
	pw := jsonx.Str(body, "newPassword")
	if pw != jsonx.Str(body, "newPassword2") {
		httpx.Error(w, http.StatusBadRequest, "دو رمز یکسان نیستند.")
		return
	}
	if why := adminPasswordRule(pw); why != "" {
		httpx.Error(w, http.StatusBadRequest, why)
		return
	}
	if why := auth.CheckPassword(pw, jsonx.Str(m, "fullName"), jsonx.Str(m, "email")); why != "" {
		httpx.Error(w, http.StatusBadRequest, why)
		return
	}
	// the token is spent only now, when the password itself is fine
	if !checkSmsCode("rt:"+id, jsonx.Str(body, "token")) {
		httpx.Error(w, http.StatusUnauthorized, "زمان تغییر رمز تمام شده است؛ دوباره «فراموشی رمز» را بزنید.")
		return
	}
	h, err := auth.HashPassword(pw)
	if err != nil {
		internalError(w)
		return
	}
	if _, err := store.Pool.Exec(r.Context(), `UPDATE users SET password_hash = $2 WHERE id = $1`, id, h); err != nil {
		internalError(w)
		return
	}
	auth.EndSessions(r.Context(), id, "")
	auth.ClearLocks(jsonx.Str(m, "email"))
	adminAudit(r, jsonx.Str(m, "email"), "رمز مدیر با کد پیامکی عوض شد")
	httpx.OK(w)
}

func adminAudit(r *http.Request, email, text string) {
	entry := jsonx.M{
		"id": fmt.Sprintf("aud-ar-%d", time.Now().UnixNano()), "timestamp": jalali.Timestamp(time.Now()),
		"userName": "ناشناس", "userEmail": email, "action": "SECURITY_EVENT", "severity": "CRITICAL", "details": text,
	}
	for k, v := range ipFields(r) {
		entry[k] = v
	}
	insertJournal(entry)
}

// the person's own switch: GET /api/auth/sms-login (state), POST /api/auth/sms-login/send (a code to the number in the user card),
// POST /api/auth/sms-login {enabled, code} (on only with the right code, so a wrong number can never lock the person out; off needs no code)
func smsLoginState(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	mode := jsonx.Str(mainSettings(r.Context()), "smsLogin")
	byConsole := mode == "all" || (mode == "admins" && me.IsAdmin())
	httpx.JSON(w, http.StatusOK, map[string]any{
		"enabled": jsonx.Bool(me.M, "smsLogin"), "byConsole": byConsole, "mobile": maskMobile(userMobile(me.M)),
		"hasMobile": userMobile(me.M) != "", "ready": smsReady(r.Context()) && !DemoMode,
	})
}

func smsLoginSend(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	mob := userMobile(me.M)
	if DemoMode || !smsReady(r.Context()) {
		httpx.Error(w, http.StatusBadRequest, "پنل پیامک هنوز آماده نیست؛ از مدیر سیستم بخواهید آن را در تنظیمات پیامک روشن کند.")
		return
	}
	if mob == "" {
		httpx.Error(w, http.StatusBadRequest, "شمارهٔ موبایل شما در کارت کاربری ثبت نشده است؛ از مدیر بخواهید در «کاربران» شمارهٔ ۱۱ رقمی شما را بنویسد.")
		return
	}
	if !allow("sle:"+me.ID(), 3, 10*time.Minute) {
		httpx.Error(w, http.StatusTooManyRequests, "درخواست زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید.")
		return
	}
	c := newSmsCode("enable:"+me.ID(), 10*time.Minute)
	if _, err := sms.SendTemplateAndLog(r.Context(), "فعال‌سازی ورود با پیامک", mob, "login_code", map[string]string{"number": c, "name": me.Name(), "company": sms.Company(r.Context())}); err != nil {
		httpx.Error(w, http.StatusBadGateway, "ارسال کد پیامکی انجام نشد: "+err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "mobile": maskMobile(mob)})
}

func smsLoginSet(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	on := jsonx.Bool(body, "enabled")
	if on && !checkSmsCode("enable:"+me.ID(), jsonx.Str(body, "code")) {
		httpx.Error(w, http.StatusUnauthorized, "کد پیامکی نادرست است یا منقضی شده. دوباره کد بخواهید.")
		return
	}
	if _, err := store.Pool.Exec(r.Context(), `UPDATE users SET data = jsonb_set(data, '{smsLogin}', $2::jsonb) WHERE id = $1`, me.ID(), fmt.Sprint(on)); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

func registerSmsLogin(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/auth/sms-login", auth.Require(smsLoginState))
	mux.HandleFunc("POST /api/auth/sms-login/send", auth.Require(smsLoginSend))
	mux.HandleFunc("POST /api/auth/sms-login", auth.Require(smsLoginSet))
	auth.SmsStep = smsLoginStep
	mux.HandleFunc("POST /api/auth/admin-forgot", adminForgot)
	mux.HandleFunc("POST /api/auth/admin-verify", adminVerify)
	mux.HandleFunc("POST /api/auth/admin-reset", adminReset)
}
