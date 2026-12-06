package voip

import (
	"context"
	"strings"
	"regexp"
	"sync"
	"time"

	"automation/server/internal/notify"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// "PJSIP/501-0000001a" or "SIP/501-00000012" -> the extension 501 (trunks and Local channels do not match an extension).
var channelExt = regexp.MustCompile(`^(?:PJSIP|SIP|IAX2)/([0-9A-Za-z_*#+]+)-[0-9a-fA-F]+$`)

var (
	seenMu sync.Mutex
	seen   = map[string]time.Time{}
)

// firstTime is true the first time an id is seen within a minute (one ringing leg can be reported twice).
func firstTime(id string) bool {
	if id == "" {
		return true
	}
	seenMu.Lock()
	defer seenMu.Unlock()
	now := time.Now()
	for k, t := range seen {
		if now.Sub(t) > time.Minute {
			delete(seen, k)
		}
	}
	if _, ok := seen[id]; ok {
		return false
	}
	seen[id] = now
	return true
}

func pick(ev Event, keys ...string) string {
	for _, k := range keys {
		if v := ev[k]; v != "" && v != "<unknown>" {
			return v
		}
	}
	return ""
}

// userByExtension returns the id and full name of the active user who owns the extension.
func userByExtension(ctx context.Context, ext string) (id, name string, ok bool) {
	err := store.Pool.QueryRow(ctx,
		`SELECT id, COALESCE(data->>'fullName', '') FROM users
		 WHERE (data->>'extension' = $1 OR COALESCE(data->'extensions', '[]'::jsonb) @> to_jsonb($1::text)) AND COALESCE((data->>'isActive')::boolean, true) LIMIT 1`, ext).Scan(&id, &name)
	return id, name, err == nil
}

// customerByPhone finds a CRM customer whose phone ends with the same last 10 digits as the caller's number.
func customerByPhone(ctx context.Context, number string) (id, name string, ok bool) {
	var d strings.Builder
	for _, r := range number {
		if r >= '0' && r <= '9' {
			d.WriteRune(r)
		}
	}
	digits := d.String()
	if len(digits) < 7 {
		return "", "", false
	}
	if len(digits) > 10 {
		digits = digits[len(digits)-10:]
	}
	var raw []byte
	err := store.Pool.QueryRow(ctx,
		`SELECT id, data FROM crm_customers
		 WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(data->'phones', '[]'::jsonb)) p
		               WHERE right(regexp_replace(p, '\D', '', 'g'), $2) = $1)
		    OR right(regexp_replace(COALESCE(data->>'repMobile', ''), '\D', '', 'g'), $2) = $1
		    OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(data->'reps', '[]'::jsonb)) r
		               WHERE right(regexp_replace(COALESCE(r->>'mobile', ''), '\D', '', 'g'), $2) = $1) LIMIT 1`, digits, len(digits)).Scan(&id, &raw)
	if err != nil {
		return "", "", false
	}
	return id, customerCallName(jsonx.Decode(raw), digits), true
}

func lastDigits(s string, n int) string {
	var d strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			d.WriteRune(r)
		}
	}
	x := d.String()
	if len(x) > n {
		x = x[len(x)-n:]
	}
	return x
}

// customerCallName is the name a call shows for a customer: «company - name», and for a company the REPRESENTATIVE too («· نماینده: …»): the one
// whose mobile rang, or else the main representative of the company.
func customerCallName(c jsonx.M, digits string) string {
	name := jsonx.Str(c, "name")
	if co := jsonx.Str(c, "company"); co != "" {
		name = co + " - " + name
	}
	rep := ""
	if lastDigits(jsonx.Str(c, "repMobile"), len(digits)) == digits && jsonx.Str(c, "repName") != "" {
		rep = jsonx.Str(c, "repName")
	}
	if rep == "" {
		for _, v := range jsonx.Arr(c, "reps") {
			if m, ok := v.(map[string]any); ok && lastDigits(jsonx.Str(m, "mobile"), len(digits)) == digits && jsonx.Str(m, "name") != "" {
				rep = jsonx.Str(m, "name")
				break
			}
		}
	}
	if rep == "" {
		rep = jsonx.Str(c, "repName")
	}
	if rep != "" && !strings.Contains(name, rep) {
		name += " · نماینده: " + rep
	}
	return name
}

// callers remembers who is calling, by the id of the channel (older phone systems name the caller only when the channel
// is created, not again when the dialplan reaches «Dial»).
var (
	callerMu sync.Mutex
	callers  = map[string][2]string{} // channel id -> {number, name}
	callerAt = map[string]time.Time{}
)

// rememberCaller keeps the caller's number of a channel. A trunk usually reports it later than the channel's birth
// («Newcallerid», «Newstate»), so every such event updates it, under the channel's id and under the call's id.
func rememberCaller(ev Event) {
	num := pick(ev, "CallerIDNum")
	if num == "" {
		return
	}
	callerMu.Lock()
	defer callerMu.Unlock()
	now := time.Now()
	for k, t := range callerAt {
		if now.Sub(t) > 3*time.Minute {
			delete(callerAt, k)
			delete(callers, k)
		}
	}
	name := pick(ev, "CallerIDName")
	uid, linked := pick(ev, "Uniqueid", "UniqueID"), pick(ev, "Linkedid", "LinkedID")
	if uid != "" {
		callers[uid], callerAt[uid] = [2]string{num, name}, now
	}
	// only the call's first channel speaks for the caller (the other legs carry the numbers of the people being called)
	if linked != "" && (uid == "" || uid == linked) {
		callers[linked], callerAt[linked] = [2]string{num, name}, now
	}
}

func callerOf(ev Event) (number, name string) {
	number, name = pick(ev, "CallerIDNum", "ConnectedLineNum"), pick(ev, "CallerIDName")
	if number != "" {
		return
	}
	callerMu.Lock()
	defer callerMu.Unlock()
	for _, id := range []string{pick(ev, "Uniqueid", "UniqueID"), pick(ev, "Linkedid", "LinkedID")} {
		if c, ok := callers[id]; ok && id != "" {
			return c[0], c[1]
		}
	}
	return
}

// shortLabel is true for a short all-digit "number" (up to five digits) that no person owns: the phone system's own labels
// (ring group, queue, IVR, trunk) look like this, and some legs of a call carry such a label instead of the caller's number.
func shortLabel(ctx context.Context, n string) bool {
	if n == "" || len(n) > 5 || !digitsOnly.MatchString(n) {
		return false
	}
	_, _, isUser := userByExtension(ctx, n)
	return !isUser
}

// realCaller replaces a phone-system label (like 8003) by the number of the person who is really calling: the number the
// first channel of the call carried, or a number written in the caller's name field.
func realCaller(ctx context.Context, ev Event, ext, number, name string) (string, string) {
	if !shortLabel(ctx, number) || number == ext {
		return number, name
	}
	candidates := []string{name}
	callerMu.Lock()
	for _, id := range []string{pick(ev, "Linkedid", "LinkedID"), pick(ev, "Uniqueid", "UniqueID")} {
		if c, ok := callers[id]; ok && id != "" {
			candidates = append(candidates, c[0], c[1])
		}
	}
	callerMu.Unlock()
	candidates = append(candidates, pick(ev, "ConnectedLineNum"))
	for _, c := range candidates {
		var d []byte
		for i := 0; i < len(c); i++ {
			if c[i] >= '0' && c[i] <= '9' {
				d = append(d, c[i])
			}
		}
		if len(d) >= 7 && sameLenNumber(c) {
			Logf("شمارهٔ کوتاه «%s» برچسب سیستم تلفن است، نه شمارهٔ تماس‌گیرنده؛ به‌جای آن %s نشان داده شد.", number, string(d))
			return string(d), ""
		}
	}
	Logf("هشدار: شمارهٔ تماس‌گیرنده «%s» کوتاه است و شمارهٔ دیگری برای تماس‌گیرنده پیدا نشد (ممکن است برچسب گروه/صف/آی‌وی‌آر باشد). از «ضبط رویدادها» برای دیدن رویدادهای خام استفاده کنید.", number)
	return number, name
}

// sameLenNumber: the text is a phone number and not a sentence that happens to contain digits.
func sameLenNumber(s string) bool {
	letters := 0
	for _, r := range s {
		if r > 127 || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') {
			letters++
		}
	}
	return letters == 0
}

// arrivalContext: where the dialplan hands a call to a number inside the company: an extension (directly, or from an inbound route / IVR),
// a ring group, a queue, a conference, an IVR or an announcement. Any number the person creates in the phone system (100, 400, 500…) is
// handled the same way: nothing here depends on the number itself. Calls that merely pass «from-internal» (dialling out) are not arrivals.
var arrivalContext = regexp.MustCompile(`^(ext-local|ext-group|ext-queues|ext-meetme|ext-findmefollow|ext-fax|from-did-direct|ivr-[0-9]+|app-[a-z0-9-]+)$`)

// appDataExt: the extensions in what «Dial» was told to call, e.g. «SIP/500&SIP/501,30,tT» or «Local/500@from-internal/n».
var appDataExt = regexp.MustCompile(`^(?:(?:SIP|PJSIP|IAX2)/|Local/(?:FMPR-)?)([0-9]{2,8})(?:@.*)?$`)

func dialedExts(appData string) []string {
	first := appData
	if i := strings.Index(first, ","); i >= 0 {
		first = first[:i]
	}
	var out []string
	for _, tok := range strings.Split(first, "&") {
		if m := appDataExt.FindStringSubmatch(strings.TrimSpace(tok)); m != nil {
			out = append(out, m[1])
		}
	}
	return out
}

var (
	popMu   sync.Mutex
	popLast = map[string]time.Time{}
)

// samePopupWithin is false when this caller was already announced for this extension a moment ago.
func samePopupWithin(ext, number string, d time.Duration) bool {
	popMu.Lock()
	defer popMu.Unlock()
	now := time.Now()
	for k, t := range popLast {
		if now.Sub(t) > time.Minute {
			delete(popLast, k)
		}
	}
	k := ext + "|" + number
	if t, ok := popLast[k]; ok && now.Sub(t) < d {
		return false
	}
	popLast[k] = now
	return true
}

// popup tells the owner of an extension that a call is coming in.
func popup(ev Event, ext string) {
	// the same call can reach one extension in several ways (the dialplan, a ring group, the phone itself): one pop-up
	if !firstTime("call|" + ext + "|" + pick(ev, "Linkedid", "LinkedID", "Uniqueid", "UniqueID")) {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	uid, _, ok := userByExtension(ctx, ext)
	ownerless := false
	if !ok {
		if !digitsOnly.MatchString(ext) {
			return
		}
		// an extension nobody owns in Hoormand (a diverted or follow-me number): the people who see every call of the company are told
		ownerless = true
		Logf("داخلی %s صاحب ندارد؛ پاپ‌آپ برای کسانی که همهٔ تماس‌های شرکت را می‌بینند فرستاده می‌شود.", ext)
	} else {
		Logf("داخلی %s برای کاربر %s زنگ می‌خورد.", ext, uid)
	}
	number, callerName := callerOf(ev)
	for try := 0; number == "" && try < 6; try++ { // the trunk may report the caller's number a moment after the call arrives
		time.Sleep(400 * time.Millisecond)
		number, callerName = callerOf(ev)
	}
	number, callerName = realCaller(ctx, ev, ext, number, callerName)
	number = FullNumber(number)
	if number == ext { // the first leg of a call the person started from the app rings their own phone
		Logf("داخلی %s برای تماسی که خودش از برنامه شروع کرده زنگ می‌خورد؛ پاپ‌آپ لازم نیست.", ext)
		return
	}
	// One call is reported by several channels (the trunk, the follow-me legs, the ring group's legs) and some of them do not
	// know the caller. An extension gets one pop-up for all of them: the first one that is ready wins (the ones that know the
	// number are ready at once, the others have waited for it above).
	if !samePopupWithin(ext, "", 8*time.Second) {
		return
	}
	who := number
	if who == "" {
		who = "شمارهٔ ناشناس"
	}
	_, extName, extOwner := userByExtension(ctx, number)
	if extOwner && extName != "" {
		who = extName + " (" + number + ")"
	} else if sn, ok := StaffByPhone(ctx, number); ok {
		who = sn + " (همکار شرکت · " + number + ")"
	} else if callerName != "" && callerName != number && !sameDigits(callerName, number) {
		who = callerName + " (" + number + ")"
	}
	note := notify.Note{Kind: "call", Label: "تماس ورودی", Title: "تماس ورودی از " + who, Body: "داخلی " + ext, Repeat: true}
	if cid, cname, found := customerByPhone(ctx, number); found {
		kind := "مشتری"
		var ctype string
		_ = store.Pool.QueryRow(ctx, `SELECT COALESCE(data->>'contactType', '') FROM crm_customers WHERE id = $1`, cid).Scan(&ctype)
		if l, ok := map[string]string{"SUPPLIER": "تأمین‌کننده", "COLLEAGUE": "همکار", "AGENT": "نماینده", "OTHER": "دفتر تلفن"}[ctype]; ok {
			kind = l
		}
		note.Title = "تماس ورودی از " + kind + ": " + cname
		note.Body = number + " · داخلی " + ext
		if ctype == "" {
			note.Ref = map[string]any{"type": "customer", "id": cid}
		}
	} else if sn, isStaff := StaffByPhone(ctx, number); isStaff {
		// a colleague ringing from their mobile: no «save as customer»
		note.Title = "تماس از همکار: " + sn
		note.Body = number + " · داخلی " + ext
	} else if !extOwner {
		// an unknown number: the pop-up offers «ذخیره به‌عنوان مشتری» (a colleague's extension is not unknown)
		note.Ref = map[string]any{"type": "phone", "id": number}
	}
	if ownerless {
		note.Body = strings.TrimSpace(note.Body + " (داخلی بدون صاحب)")
		if watchers := callWatchers(ctx, ""); len(watchers) > 0 {
			notify.Notify(ctx, watchers, note, "")
			Logf("پاپ‌آپ تماس داخلی بی‌صاحب %s فرستاده شد: %s", ext, note.Title)
		}
		return
	}
	notify.Notify(ctx, []string{uid}, note, "")
	Logf("پاپ‌آپ برای کاربر %s فرستاده شد: %s", uid, note.Title)
	// the people allowed to see every call of the company (user right «canSeeAllCalls», and the top manager) get one pop-up per call
	if firstTime("callwatch|" + pick(ev, "Linkedid", "LinkedID", "Uniqueid", "UniqueID") + "|" + number) {
		if watchers := callWatchers(ctx, uid); len(watchers) > 0 {
			wn := note
			wn.Body = strings.TrimSpace(wn.Body + " · به " + ownerName(ctx, uid))
			notify.Notify(ctx, watchers, wn, "")
		}
	}
}

// callWatchers lists who sees every incoming call of the company, except the person the call is for.
func callWatchers(ctx context.Context, except string) []string {
	rows, err := store.Pool.Query(ctx, `SELECT id FROM users WHERE id <> $1 AND COALESCE(data->>'isActive', 'true') <> 'false' AND (data->>'canSeeAllCalls' = 'true' OR data->>'role' = 'SUPER_ADMIN')`, except)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

func ownerName(ctx context.Context, uid string) string {
	var n string
	_ = store.Pool.QueryRow(ctx, `SELECT COALESCE(data->>'fullName', '') FROM users WHERE id = $1`, uid).Scan(&n)
	return n
}

// WatchCalls turns "a phone is ringing" events into a pop-up for the owner of that extension. It reacts to
//   - «DialBegin»: a phone really starts to ring,
//   - «Newexten» with the application «Dial»: the phone system TRIES to call the extension, even when its phone (the
//     softphone on the computer) is switched off and therefore never rings. This needs the event class «dialplan».
func WatchCalls(c *Client) {
	c.OnEvent = func(ev Event) {
		captureEvent(ev)
		journalEvent(ev)
		sampleRinging(ev)
		switch ev["Event"] {
		case "Newchannel":
			rememberCaller(ev)
		case "Cdr":
			// the journal needs a moment to write its own row first; the phone system's record is only the second source
			go func() { time.Sleep(3 * time.Second); recordCdr(ev) }()
		case "DialBegin":
			extNum := ringingExt(ev["DestChannel"])
			if extNum == "" || !firstTime(pick(ev, "DestUniqueID", "DestUniqueid")) {
				return
			}
			go popup(ev, extNum)
		case "Newexten":
			// the call reaches an extension in the dialplan (also one nobody owns that only forwards to a mobile): tell at once, not at hang-up
			if ext := pick(ev, "Extension", "Exten"); arrivalContext.MatchString(ev["Context"]) && digitsOnly.MatchString(ext) && ev["Priority"] == "1" {
				go popup(ev, ext)
				return
			}
			if !strings.EqualFold(ev["Application"], "Dial") {
				return
			}
			for _, e := range dialedExts(ev["AppData"]) {
				go popup(ev, e)
			}
		}
	}
}

var (
	sampleMu sync.Mutex
	sampleAt time.Time
	sampleN  int
)

// sampleRinging writes a short description of the first few ringing events of every hour into the diary, so that a
// missing pop-up can be explained from what the phone system really sends (name of the event, channels, caller).
func sampleRinging(ev Event) {
	ringing := ev["Event"] == "DialBegin" || (ev["Event"] == "Newstate" && strings.EqualFold(ev["ChannelStateDesc"], "Ringing"))
	if !ringing {
		return
	}
	sampleMu.Lock()
	defer sampleMu.Unlock()
	if time.Since(sampleAt) > time.Hour {
		sampleAt, sampleN = time.Now(), 0
	}
	if sampleN >= 12 {
		return
	}
	sampleN++
	Logf("نمونهٔ رویداد زنگ از ایزابل: Event=%s Channel=%s DestChannel=%s Caller=%s Context=%s Exten=%s DestExten=%s DialString=%s", ev["Event"], ev["Channel"], pick(ev, "DestChannel", "Destination"), pick(ev, "CallerIDNum", "ConnectedLineNum"), ev["Context"], ev["Exten"], ev["DestExten"], pick(ev, "DialString", "Dialstring"))
}

// localExt is «Local/500@from-internal-0000;1»: how ring groups, follow-me and queues call an extension.
// «FMPR-500» is the primary leg of the follow-me of extension 500 (the extension itself rings there).
var localExt = regexp.MustCompile(`^Local/(?:FMPR-)?([0-9]{2,8})@[^;]+;[12]$`)

// ringingExt returns the extension a channel belongs to (a phone «SIP/500-0000001b» or a «Local/500@…» leg), or "".
func ringingExt(ch string) string {
	if m := channelExt.FindStringSubmatch(ch); m != nil {
		return m[1]
	}
	if m := localExt.FindStringSubmatch(ch); m != nil {
		return m[1]
	}
	return ""
}

// sameDigits is true when two texts are the same number written differently (9132019476 and 09132019476).
func sameDigits(a, b string) bool {
	keep := func(s string) string {
		var d []byte
		for i := 0; i < len(s); i++ {
			if s[i] >= '0' && s[i] <= '9' {
				d = append(d, s[i])
			}
		}
		if len(d) > 10 {
			d = d[len(d)-10:]
		}
		return string(d)
	}
	x, y := keep(a), keep(b)
	return x != "" && x == y
}
