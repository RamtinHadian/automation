package demo

import (
	"context"
	"fmt"
	"strings"
	"time"

	"automation/server/internal/jalali"
	"automation/server/internal/jsonx"
)

// Demo only: the parts of the system that would otherwise open empty (letters, orders, group chats, contracts, exams, recruitment, campaigns…)
// get ready made, made-up content, so a visitor sees every screen working. Everything here is invented; it is written on every demo reset.

func jday(t time.Time) string {
	y, m, d := jalali.FromGregorian(t.In(tehran).Year(), int(t.In(tehran).Month()), t.In(tehran).Day())
	return fa(y) + "/" + faPad(m) + "/" + faPad(d)
}

func faPad(n int) string {
	if n < 10 {
		return "۰" + fa(n)
	}
	return fa(n)
}

func addFill(ctx context.Context, now time.Time, by map[string]account) error {
	ago := func(h int) time.Time { return now.Add(-time.Duration(h) * time.Hour) }
	nm := func(id string) string { return by[id].Name }
	ceo := "demo-ceo"

	if err := exec(ctx, `TRUNCATE incoming_letters, incoming_categories, internal_letters, admin_orders, chat_groups, chat_group_messages, contracts, contract_templates,
		exams, exam_questions, exam_attempts, wh_product_images, voip_transcripts, recruit_jobs, recruit_candidates, campaigns, archive_items, archive_folders, reminder_deadlines, inbox_messages`); err != nil {
		return err
	}

	// ---------------------------------------------------------------- incoming letters (register, categories, referrals)
	for _, c := range []string{"دولتی و ادارات", "بانکی و مالی", "مشتریان", "تأمین‌کنندگان", "حقوقی و قراردادها", "دعوتنامه و همایش"} {
		if err := exec(ctx, `INSERT INTO incoming_categories (name) VALUES ($1)`, c); err != nil {
			return err
		}
	}
	type inl struct {
		n, subject, sender, senderNo, cat, summary string
		daysAgo                                    int
		refs                                       []string
		note                                       string
	}
	ins := []inl{
		{"و-۱۰۱", "درخواست استعلام قیمت سامانه اتوماسیون اداری", "شرکت تدبیر صنعت پارس", "۱۲۴/۱۴۰۵", "مشتریان", "شرکت تدبیر صنعت پارس برای ۴۵ کاربر استعلام قیمت سامانه اتوماسیون اداری و ماژول انبار را خواسته و مهلت پاسخ را پایان هفتهٔ جاری اعلام کرده است.", 2, []string{"demo-sales", "demo-sales2"}, "لطفاً تا پایان هفته پیش‌فاکتور و پیشنهاد فنی را آماده و برای من ارسال کنید."},
		{"و-۱۰۲", "ابلاغیهٔ تمدید مهلت ارائهٔ اظهارنامهٔ مالیاتی", "سازمان امور مالیاتی کشور", "۹۸۷۶/۲۳۰/۱۴۰۵", "دولتی و ادارات", "مهلت ارائهٔ اظهارنامهٔ مالیات بر ارزش افزوده تا پایان ماه جاری تمدید شد. ارائهٔ اظهارنامه پس از مهلت مشمول جریمه است.", 4, []string{"demo-staff", "demo-fin2"}, "مدارک را کامل کنید و پیش از پایان مهلت اظهارنامه را ثبت کنید."},
		{"و-۱۰۳", "اعلام تغییر شمارهٔ حساب و شعبه", "بانک ملت، شعبهٔ ونک", "۵۵۲/ب/۱۴۰۵", "بانکی و مالی", "شمارهٔ حساب جاری شرکت به‌دلیل ادغام شعبه تغییر کرده است؛ شمارهٔ شبای جدید در پیوست آمده و از اول ماه آینده مبنای واریزها خواهد بود.", 6, []string{"demo-fin2"}, "شمارهٔ جدید را در پیش‌فاکتورها و قراردادها به‌روز کنید."},
		{"و-۱۰۴", "دعوت به همایش فناوری و تحول دیجیتال", "انجمن انفورماتیک ایران", "۳۱۲/ه/۱۴۰۵", "دعوتنامه و همایش", "همایش یک‌روزهٔ تحول دیجیتال در سازمان‌ها، با سخنرانی مدیران فناوری و نمایشگاه جانبی، در تالار همایش‌های برج میلاد برگزار می‌شود.", 9, []string{"demo-it1"}, "برای شرکت یک نفر از تیم فناوری هماهنگ شود."},
		{"و-۱۰۵", "پیشنهاد همکاری در تأمین تجهیزات شبکه", "شرکت سیم‌افزار آریا", "۷۷/۱۴۰۵", "تأمین‌کنندگان", "شرکت سیم‌افزار آریا آمادگی خود را برای تأمین سوئیچ، تجهیزات بی‌سیم و کابل‌کشی با تخفیف عمده و گارانتی دو ساله اعلام کرده است.", 12, []string{"demo-fin3", "demo-it3"}, "کارشناس فنی نمونهٔ قیمت و کاتالوگ را بررسی و گزارش دهد."},
		{"و-۱۰۶", "پیش‌نویس قرارداد پشتیبانی سالانه", "گروه صنعتی سپهر", "۴۴/ق/۱۴۰۵", "حقوقی و قراردادها", "پیش‌نویس قرارداد پشتیبانی یک‌ساله با زمان پاسخ‌گویی ۴ ساعته و گزارش ماهانه برای بررسی حقوقی و اعلام نظر ارسال شده است.", 15, []string{"demo-gen2"}, "بررسی حقوقی انجام و موارد اصلاحی در جلسهٔ آینده مطرح شود."},
		{"و-۱۰۷", "شکایت از تأخیر در تحویل تجهیزات", "فروشگاه زنجیره‌ای آرمان", "۲۰۸/۱۴۰۵", "مشتریان", "مشتری از تأخیر ده‌روزه در تحویل سفارش تجهیزات شکایت دارد و درخواست جبران یا تعیین تاریخ قطعی تحویل کرده است.", 18, []string{"demo-sales3", "demo-fin3"}, "با مشتری تماس بگیرید، تاریخ تحویل را قطعی کنید و نتیجه را بنویسید."},
		{"و-۱۰۸", "درخواست همکاری در پروژهٔ شهر هوشمند", "شهرداری منطقهٔ ۶", "۱۱۰۵/۱۴۰۵", "دولتی و ادارات", "شهرداری برای پروژهٔ یکپارچه‌سازی خدمات الکترونیک شهری از شرکت‌های دانش‌بنیان پیشنهاد فنی و مالی دریافت می‌کند.", 21, nil, ""},
	}
	for i, l := range ins {
		at := now.AddDate(0, 0, -l.daysAgo)
		refs := []any{}
		for j, uid := range l.refs {
			st := "PENDING"
			if i%2 == 1 && j == 0 {
				st = "SEEN"
			}
			refs = append(refs, map[string]any{"toId": uid, "toName": nm(uid), "note": l.note, "at": iso(at.Add(time.Hour)), "byName": nm("demo-secretary"), "status": st})
		}
		doc := jsonx.M{"id": fmt.Sprintf("demo-in-%d", i+1), "number": l.n, "subject": l.subject, "senderName": l.sender, "senderLetterNo": l.senderNo,
			"letterDate": jday(at.AddDate(0, 0, -1)), "receivedDate": jday(at), "summary": l.summary, "category": l.cat,
			"registeredById": "demo-secretary", "registeredByName": nm("demo-secretary"), "createdAt": iso(at), "referrals": refs, "hasFile": false}
		if err := exec(ctx, `INSERT INTO incoming_letters (id, data, referred, created_at) VALUES ($1, $2::jsonb, $3, $4)`, jsonx.Str(doc, "id"), jsonx.Encode(doc), append([]string{}, l.refs...), at); err != nil {
			return err
		}
	}

	// ---------------------------------------------------------------- internal letters (correspondence inside the office)
	type icl struct {
		n, subject, body, from, to string
		hoursAgo                   int
		chain                      []string
		read                       bool
	}
	ics := []icl{
		{"م-۲۰۱", "گزارش عملکرد فروش فصل", "با سلام و احترام\nگزارش عملکرد فروش فصل جاری شامل تعداد فرصت‌ها، پیش‌فاکتورهای صادرشده و نرخ تبدیل تهیه شد. فروش نسبت به فصل قبل ۱۲ درصد رشد داشته و بیشترین سهم مربوط به بخش سازمانی است. خواهشمند است مطالعه و نظر خود را اعلام فرمایید.", "demo-sales", ceo, 30, nil, true},
		{"م-۲۰۲", "درخواست خرید تجهیزات رایانه‌ای", "با سلام\nبه‌دلیل افزایش همکاران جدید، به ۶ دستگاه رایانهٔ کاری و ۳ نمایشگر نیاز است. برآورد هزینه در پیوست آمده است. خواهشمند است دستور خرید صادر شود.", "demo-it2", ceo, 52, []string{"demo-it1"}, true},
		{"م-۲۰۳", "دستور تهیهٔ بودجهٔ سالانه", "با سلام و احترام\nلطفاً بودجهٔ پیشنهادی واحد خود را برای سال آینده با تفکیک هزینه‌های جاری و سرمایه‌ای تا پایان ماه جاری تهیه و ارسال کنید.", ceo, "demo-fin2", 70, nil, true},
		{"م-۲۰۴", "درخواست مجوز دورهٔ آموزشی", "احتراماً، برگزاری دورهٔ آموزشی «مهارت‌های مذاکره و فروش» برای همکاران فروش در دو روز آینده پیشنهاد می‌شود. هزینهٔ دوره و برنامهٔ زمانی پیوست است.", "demo-hr3", ceo, 6, []string{"demo-hr1"}, false},
		{"م-۲۰۵", "تأییدیهٔ پرداخت صورت‌حساب تأمین‌کننده", "با سلام\nصورت‌حساب شرکت سیم‌افزار آریا به مبلغ ۱۸۵٫۰۰۰٫۰۰۰ تومان بررسی و صحت آن تأیید شد. لطفاً جهت پرداخت دستور فرمایید.", "demo-fin3", ceo, 20, nil, false},
		{"م-۲۰۶", "گزارش اختلال شبکهٔ طبقهٔ دوم", "احتراماً، دیروز حدود دو ساعت شبکهٔ طبقهٔ دوم قطع بود. علت خرابی سوئیچ اصلی بود که تعویض شد. برای جلوگیری از تکرار، خرید یک سوئیچ یدک پیشنهاد می‌شود.", "demo-it3", "demo-it1", 28, nil, true},
		{"م-۲۰۷", "ابلاغ برنامهٔ ساعات کاری ماه رمضان", "با سلام\nساعات کاری در ماه رمضان از ساعت ۸ تا ۱۴ تعیین شده است. لطفاً همکاران واحد خود را مطلع کنید.", ceo, "demo-gen2", 100, nil, true},
	}
	for i, l := range ics {
		at := ago(l.hoursAgo)
		people := []string{l.from, l.to}
		hist := []any{map[string]any{"at": iso(at), "byId": l.from, "byName": nm(l.from), "action": "CREATED"}}
		holder, status := l.to, "DELIVERED"
		if len(l.chain) > 0 {
			holder, status = l.chain[0], "IN_CHAIN"
			people = append(people, holder)
			hist = append(hist, map[string]any{"at": iso(at.Add(10 * time.Minute)), "byId": l.from, "byName": nm(l.from), "action": "SENT", "toId": holder, "toName": nm(holder), "note": "برای بررسی و ارسال به مدیرعامل"})
		} else {
			hist = append(hist, map[string]any{"at": iso(at.Add(10 * time.Minute)), "byId": l.from, "byName": nm(l.from), "action": "DELIVERED", "toId": l.to, "toName": nm(l.to)})
		}
		readBy := map[string]any{}
		if l.read {
			readBy[l.to] = iso(at.Add(40 * time.Minute))
		}
		pa := make([]any, len(people))
		for k, p := range people {
			pa[k] = p
		}
		doc := jsonx.M{"id": fmt.Sprintf("demo-ic-%d", i+1), "number": l.n, "subject": l.subject, "body": l.body, "senderId": l.from, "senderName": nm(l.from), "senderDept": "",
			"toId": l.to, "toName": nm(l.to), "createdAt": iso(at), "history": hist, "readBy": readBy, "status": status, "holderId": holder, "holderName": nm(holder), "people": pa}
		if err := exec(ctx, `INSERT INTO internal_letters (id, sender_id, holder_id, status, people, data, created_at) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
			jsonx.Str(doc, "id"), l.from, holder, status, people, jsonx.Encode(doc), at); err != nil {
			return err
		}
	}

	// ---------------------------------------------------------------- administrative orders
	type ord struct {
		n, subject, body, kind string
		to, cc                 []string
		hoursAgo               int
	}
	for i, o := range []ord{
		{"د-۳۰۱", "ابلاغ برنامهٔ جلسات هفتگی", "جلسهٔ هماهنگی واحدها هر یکشنبه ساعت ۹ صبح در اتاق جلسات برگزار می‌شود. حضور مدیران واحدها الزامی است و گزارش کوتاه واحد باید پیش از جلسه ارسال شود.", "order", []string{"demo-sales", "demo-fin2", "demo-hr1", "demo-it1"}, []string{"demo-gen2"}, 26},
		{"د-۳۰۲", "دستور بازبینی قراردادهای در حال اجرا", "تمام قراردادهای در حال اجرا تا پایان هفتهٔ آینده بازبینی شود و قراردادهایی که کمتر از ۳۰ روز به پایانشان مانده، برای تمدید یا فسخ گزارش شود.", "order", []string{"demo-gen2", "demo-fin2"}, nil, 80},
		{"د-۳۰۳", "اطلاعیهٔ تعطیلی رسمی", "به اطلاع می‌رسد روز پنجشنبه به‌مناسبت تعطیلی رسمی، شرکت تعطیل است. فعالیت‌های فوری از طریق تلفن همراه مسئول واحد پیگیری شود.", "notice", []string{"demo-staff", "demo-sales", "demo-it2", "demo-hr2"}, nil, 150},
	} {
		sender, title := ceo, "مدیرعامل"
		if o.n == "د-۳۰۲" { // one order comes from a deputy to the CEO and a colleague, so the received box is not empty either
			sender, title, o.to = "demo-gen2", "معاون اداری", []string{ceo, "demo-fin2"}
		}
		names, cnames := []any{}, []any{}
		ids, cids := make([]any, len(o.to)), make([]any, len(o.cc))
		for k, id := range o.to {
			names, ids[k] = append(names, nm(id)), id
		}
		for k, id := range o.cc {
			cnames, cids[k] = append(cnames, nm(id)), id
		}
		doc := jsonx.M{"id": fmt.Sprintf("demo-ord-%d", i+1), "number": o.n, "subject": o.subject, "body": o.body, "senderId": sender, "senderName": nm(sender), "senderTitle": title,
			"recipientIds": ids, "recipientNames": names, "copyIds": cids, "copyNames": cnames, "createdAt": iso(ago(o.hoursAgo)), "kind": o.kind, "readBy": map[string]any{o.to[0]: iso(ago(o.hoursAgo - 1))}}
		if err := exec(ctx, `INSERT INTO admin_orders (id, sender_id, recipient_ids, data, created_at) VALUES ($1,$2,$3,$4::jsonb,$5)`,
			jsonx.Str(doc, "id"), sender, append(append([]string{}, o.to...), o.cc...), jsonx.Encode(doc), ago(o.hoursAgo)); err != nil {
			return err
		}
	}

	// ---------------------------------------------------------------- archive: folders and filed letters
	for _, f := range [][3]string{{"demo-af-1", "", "قراردادها و تفاهم‌نامه‌ها"}, {"demo-af-2", "", "نامه‌های مالی و بانکی"}, {"demo-af-3", "", "مکاتبات با مشتریان"}, {"demo-af-4", "demo-af-1", "قراردادهای پشتیبانی"}} {
		if err := exec(ctx, `INSERT INTO archive_folders (id, parent_id, name) VALUES ($1, $2, $3)`, f[0], f[1], f[2]); err != nil {
			return err
		}
	}
	for i, a := range []struct{ id, folder, kind, ref, number, subject, party, note string }{
		{"demo-ai-1", "demo-af-2", "incoming", "demo-in-3", "و-۱۰۳", "اعلام تغییر شمارهٔ حساب و شعبه", "بانک ملت، شعبهٔ ونک", "برای مراجعهٔ حسابداری"},
		{"demo-ai-2", "demo-af-3", "incoming", "demo-in-1", "و-۱۰۱", "درخواست استعلام قیمت سامانه اتوماسیون اداری", "شرکت تدبیر صنعت پارس", "پیگیری فروش"},
		{"demo-ai-3", "demo-af-4", "incoming", "demo-in-6", "و-۱۰۶", "پیش‌نویس قرارداد پشتیبانی سالانه", "گروه صنعتی سپهر", "نسخهٔ حقوقی"},
		{"demo-ai-4", "demo-af-3", "internal", "demo-ic-1", "م-۲۰۱", "گزارش عملکرد فروش فصل", nm("demo-sales") + " ← " + nm(ceo), "گزارش فصلی"},
		{"demo-ai-5", "", "internal", "demo-ic-3", "م-۲۰۳", "دستور تهیهٔ بودجهٔ سالانه", nm(ceo) + " ← " + nm("demo-fin2"), ""},
	} {
		snap := jsonx.M{"number": a.number, "subject": a.subject, "party": a.party, "date": jday(ago(24 * (3 + i))), "note": a.note, "byName": nm(ceo)}
		if err := exec(ctx, `INSERT INTO archive_items (id, folder_id, kind, ref_id, archived_by, data, created_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
			a.id, a.folder, a.kind, a.ref, ceo, jsonx.Encode(snap), ago(24*(3+i))); err != nil {
			return err
		}
	}

	// ---------------------------------------------------------------- group chats
	type grp struct {
		id, name string
		members  []string
		lines    []string
	}
	for _, g := range []grp{
		{"demo-grp-sales", "تیم فروش", []string{ceo, "demo-sales", "demo-sales2", "demo-sales3", "demo-sales4"}, []string{"سلام به همه، هدف فروش این ماه را در جلسه مرور کردیم.", "من سه پیش‌فاکتور بزرگ در انتظار تأیید دارم.", "عالی، پیگیری مشتری‌های سازمانی را در اولویت بگذارید.", "گزارش تماس‌های امروز ثبت شد.", "مشتری تدبیر صنعت دمو را درخواست کرده، کسی هماهنگ کند؟", "من هماهنگ می‌کنم، ساعت ۱۱ فردا.", "یادتان باشد وضعیت فرصت‌ها را به‌روز کنید."}},
		{"demo-grp-mgr", "مدیران واحدها", []string{ceo, "demo-sales", "demo-fin2", "demo-hr1", "demo-it1", "demo-gen2"}, []string{"جلسهٔ هفتگی یکشنبه ساعت ۹ است.", "گزارش واحد مالی تا فردا ارسال می‌شود.", "برای پروژهٔ جدید نیاز به دو نفر از واحد فناوری داریم.", "هماهنگ شد، از شنبه شروع می‌کنیم.", "لطفاً درخواست‌های مرخصی را تا پنجشنبه ثبت کنید."}},
		{"demo-grp-it", "پشتیبانی و فناوری", []string{ceo, "demo-it1", "demo-it2", "demo-it3"}, []string{"به‌روزرسانی سرور امشب ساعت ۲۳ انجام می‌شود.", "پشتیبان‌گیری امروز با موفقیت تمام شد.", "درخواست پشتیبانی شمارهٔ ۴ بسته شد.", "سوئیچ طبقهٔ دوم تعویض شد.", "گزارش امنیتی هفته آماده است."}},
	} {
		if err := exec(ctx, `INSERT INTO chat_groups (id, name, member_ids, created_by, created_at) VALUES ($1,$2,$3,$4,$5)`, g.id, g.name, g.members, ceo, ago(24*9)); err != nil {
			return err
		}
		for k, txt := range g.lines {
			if err := exec(ctx, `INSERT INTO chat_group_messages (id, group_id, sender_id, text, created_at) VALUES ($1,$2,$3,$4,$5)`,
				fmt.Sprintf("%s-m%d", g.id, k), g.id, g.members[k%len(g.members)], txt, ago(60-k*7)); err != nil {
				return err
			}
		}
	}

	// ---------------------------------------------------------------- contract templates and contracts
	tpls := []jsonx.M{
		{"id": "demo-ct-1", "title": "قرارداد پشتیبانی نرم‌افزار", "kind": "service", "body": "ماده ۱ – طرفین قرارداد\nاین قرارداد میان «شرکت داده پرداز هورمند» (پشتیبان) و «……» (کارفرما) منعقد می‌شود.\n\nماده ۲ – موضوع\nارائهٔ خدمات پشتیبانی، رفع اشکال و به‌روزرسانی نرم‌افزار در مدت قرارداد.\n\nماده ۳ – مدت\nاز تاریخ …… تا تاریخ …… (یک سال شمسی).\n\nماده ۴ – مبلغ و نحوهٔ پرداخت\nمبلغ …… تومان، ۵۰٪ هنگام امضا و مابقی در پایان ماه ششم.\n\nماده ۵ – تعهدات و محرمانگی\nطرفین متعهد به حفظ اطلاعات یکدیگرند.\n\nماده ۶ – فسخ\nهر یک از طرفین با اطلاع کتبی ۳۰ روزه می‌توانند قرارداد را فسخ کنند."},
		{"id": "demo-ct-2", "title": "قرارداد فروش کالا", "kind": "sale", "body": "ماده ۱ – طرفین\nفروشنده: داده پرداز هورمند. خریدار: ……\n\nماده ۲ – موضوع\nفروش اقلام فهرست پیوست به قیمت‌های مندرج در پیش‌فاکتور.\n\nماده ۳ – تحویل\nحداکثر ۱۰ روز کاری پس از دریافت پیش‌پرداخت، در محل ……\n\nماده ۴ – گارانتی\nگارانتی کالا طبق شرایط شرکت سازنده.\n\nماده ۵ – پرداخت\n۵۰٪ پیش‌پرداخت و ۵۰٪ هنگام تحویل."},
		{"id": "demo-ct-3", "title": "تفاهم‌نامهٔ محرمانگی (NDA)", "kind": "partnership", "body": "طرفین متعهد می‌شوند اطلاعات فنی، مالی و تجاری که در جریان همکاری مبادله می‌شود را محرمانه نگه دارند و بدون رضایت کتبی طرف مقابل به اشخاص ثالث ارائه ندهند. مدت تعهد محرمانگی دو سال پس از پایان همکاری است."},
	}
	for _, t := range tpls {
		t["authorId"], t["authorName"], t["createdAt"], t["byAi"] = "demo-gen2", nm("demo-gen2"), iso(ago(24*20)), false
		if err := exec(ctx, `INSERT INTO contract_templates (id, data, created_at) VALUES ($1,$2::jsonb,$3)`, jsonx.Str(t, "id"), jsonx.Encode(t), ago(24*20)); err != nil {
			return err
		}
	}
	type con struct {
		id, title, kind, party, subject, status, number string
		amount                                          int
		startDays, endDays                              int
		author                                          string
	}
	for i, c := range []con{
		{"demo-con-1", "قرارداد پشتیبانی سالانهٔ گروه صنعتی سپهر", "service", "گروه صنعتی سپهر", "پشتیبانی و به‌روزرسانی سامانه اتوماسیون اداری", "ACTIVE", "ق-۱۴۰۵-۰۰۰۱", 240000000, -90, 275, "demo-sales"},
		{"demo-con-2", "قرارداد فروش تجهیزات شبکه به شرکت تدبیر صنعت", "sale", "شرکت تدبیر صنعت پارس", "تأمین و راه‌اندازی تجهیزات شبکه", "REGISTERED", "ق-۱۴۰۵-۰۰۰۲", 185000000, -10, 20, "demo-sales2"},
		{"demo-con-3", "تفاهم‌نامهٔ همکاری بازاریابی با آرمان", "agency", "فروشگاه زنجیره‌ای آرمان", "نمایندگی فروش در استان‌های شمالی", "SUBMITTED", "", 0, 5, 370, "demo-sales3"},
		{"demo-con-4", "قرارداد اجارهٔ دفتر شعبهٔ اصفهان", "rent", "مجتمع تجاری ملاصدرا", "اجارهٔ واحد اداری ۱۲۰ متری", "DRAFT", "", 96000000, 15, 380, "demo-fin3"},
		{"demo-con-5", "قرارداد خدمات شبکه سال گذشته", "service", "شرکت آرین تجارت", "طراحی و اجرای شبکهٔ داخلی", "COMPLETED", "ق-۱۴۰۴-۰۰۱۸", 120000000, -400, -35, "demo-it1"},
	} {
		at := ago(24 * (10 + i*9))
		doc := jsonx.M{"id": c.id, "title": c.title, "kind": c.kind, "partyName": c.party, "partyContact": "۰۹۱۲۳۴۵۶۷" + fa(80+i), "subject": c.subject, "amount": c.amount,
			"startDate": jday(now.AddDate(0, 0, c.startDays)), "endDate": jday(now.AddDate(0, 0, c.endDays)), "ownerId": c.author, "ownerName": nm(c.author),
			"body":  "ماده ۱ – طرفین\n«شرکت داده پرداز هورمند» و «" + c.party + "» توافق می‌کنند.\n\nماده ۲ – موضوع\n" + c.subject + ".\n\nماده ۳ – مدت\nاز " + jday(now.AddDate(0, 0, c.startDays)) + " تا " + jday(now.AddDate(0, 0, c.endDays)) + ".\n\nماده ۴ – پرداخت\nمطابق جدول پرداخت پیوست.\n\nماده ۵ – محرمانگی و فسخ\nطبق ضوابط عمومی شرکت.",
			"notes": "این قرارداد نمونه و فرضی است.", "status": c.status, "authorId": c.author, "authorName": nm(c.author), "createdAt": iso(at),
			"history": []any{map[string]any{"at": iso(at), "by": nm(c.author), "byId": c.author, "action": "created"}}}
		if c.number != "" {
			doc["number"], doc["registeredAt"], doc["registeredByName"] = c.number, iso(at.Add(48*time.Hour)), nm("demo-secretary")
		}
		if err := exec(ctx, `INSERT INTO contracts (id, author_id, data, created_at) VALUES ($1,$2,$3::jsonb,$4)`, c.id, c.author, jsonx.Encode(doc), at); err != nil {
			return err
		}
	}

	// ---------------------------------------------------------------- exams (question bank + one exam) and recruitment
	type qd struct {
		text, cat string
		opts      []string
		right     int
	}
	qids := []string{}
	for i, q := range []qd{
		{"کدام گزینه مهم‌ترین عامل در حفظ مشتری است؟", "فروش", []string{"قیمت پایین‌تر از رقبا", "پیگیری و پشتیبانی پس از فروش", "تبلیغات گسترده", "تخفیف‌های فصلی"}, 1},
		{"در فرایند فروش، «سرنخ» به چه کسی گفته می‌شود؟", "فروش", []string{"مشتری فعلی", "مشتری بالقوه‌ای که هنوز بررسی نشده", "رقیب تجاری", "تأمین‌کننده"}, 1},
		{"کدام مورد از اصول امنیت اطلاعات است؟", "فناوری", []string{"محرمانگی", "رنگ‌بندی", "سرعت چاپ", "اندازهٔ نمایشگر"}, 0},
		{"برای جلوگیری از از دست رفتن داده، چه اقدامی ضروری است؟", "فناوری", []string{"خاموش کردن رایانه", "پشتیبان‌گیری منظم", "حذف فایل‌های قدیمی", "افزایش روشنایی نمایشگر"}, 1},
		{"نامهٔ رسمی اداری حتماً باید دارای کدام مورد باشد؟", "اداری", []string{"شماره و تاریخ", "تصویر پس‌زمینه", "رنگ ویژه", "شعار تبلیغاتی"}, 0},
		{"اولویت‌بندی کارها با کدام معیار انجام می‌شود؟", "اداری", []string{"فوریت و اهمیت", "طول عنوان کار", "ترتیب حروف الفبا", "تعداد مخاطبان"}, 0},
		{"مالیات بر ارزش افزوده بر چه چیزی محاسبه می‌شود؟", "مالی", []string{"سود خالص", "ارزش کالا یا خدمات", "حقوق کارکنان", "سرمایهٔ ثبتی"}, 1},
		{"سند حسابداری باید دارای کدام ویژگی باشد؟", "مالی", []string{"بدهکار و بستانکار برابر", "فقط بدهکار", "بدون تاریخ", "بدون شرح"}, 0},
	} {
		id := fmt.Sprintf("demo-q-%d", i+1)
		opts := []any{}
		for k, o := range q.opts {
			opts = append(opts, map[string]any{"text": o, "correct": k == q.right})
		}
		doc := jsonx.M{"id": id, "text": q.text, "type": "SINGLE", "audience": "ALL", "points": 1, "category": q.cat, "optional": false, "sensitive": false, "options": opts}
		if err := exec(ctx, `INSERT INTO exam_questions (id, data, created_at) VALUES ($1,$2::jsonb,$3)`, id, jsonx.Encode(doc), ago(24*12)); err != nil {
			return err
		}
		qids = append(qids, id)
	}
	grades := []any{map[string]any{"min": 85, "code": "A", "label": "عالی"}, map[string]any{"min": 70, "code": "B", "label": "خوب"}, map[string]any{"min": 50, "code": "C", "label": "قابل قبول"}, map[string]any{"min": 0, "code": "D", "label": "نیازمند آموزش"}}
	qa := make([]any, len(qids))
	for i, q := range qids {
		qa[i] = q
	}
	exam := jsonx.M{"id": "demo-exam-1", "title": "آزمون آشنایی با فرایندهای سازمان", "intro": "این آزمون برای سنجش آشنایی همکاران با فرایندهای فروش، فناوری، اداری و مالی است. زمان محدود نیست.", "count": 8,
		"pool": qa, "targetIds": []any{"demo-sales", "demo-sales2", "demo-staff"}, "status": "OPEN", "grades": grades, "createdAt": iso(ago(24 * 6)), "createdById": "demo-hr1", "createdByName": nm("demo-hr1")}
	if err := exec(ctx, `INSERT INTO exams (id, data, created_at) VALUES ($1,$2::jsonb,$3)`, "demo-exam-1", jsonx.Encode(exam), ago(24*6)); err != nil {
		return err
	}
	for i, j := range []struct{ title, dept, loc, typ, salary, desc, req string }{
		{"کارشناس فروش سازمانی", "فروش و بازاریابی", "تهران", "تمام‌وقت", "طبق توافق + پورسانت", "مسئولیت مذاکره و فروش راهکارهای نرم‌افزاری به سازمان‌ها، تهیهٔ پیش‌فاکتور و پیگیری قرارداد.", "حداقل ۲ سال سابقهٔ فروش B2B، مسلط به مذاکره، آشنایی با CRM."},
		{"برنامه‌نویس وب (React و Go)", "فناوری اطلاعات", "تهران (امکان دورکاری)", "تمام‌وقت", "طبق توافق", "توسعه و نگهداری ماژول‌های سامانه اتوماسیون اداری و CRM.", "آشنایی با React، TypeScript، Go و PostgreSQL؛ سابقهٔ کار تیمی."},
		{"کارشناس پشتیبانی مشتریان", "فناوری اطلاعات", "اصفهان", "پاره‌وقت", "ساعتی", "پاسخ‌گویی به تیکت‌ها و تماس مشتریان، آموزش کار با سامانه.", "مهارت ارتباطی، آشنایی با نرم‌افزارهای اداری."},
	} {
		job := jsonx.M{"id": fmt.Sprintf("demo-job-%d", i+1), "key": fmt.Sprintf("demojob%d", i+1), "status": "OPEN", "createdAt": iso(ago(24 * (4 + i*5))), "title": j.title, "department": j.dept, "location": j.loc, "type": j.typ,
			"openings": 1 + i%2, "salaryNote": j.salary, "description": j.desc, "requirements": j.req, "benefits": "بیمهٔ تکمیلی، ناهار، آموزش مداوم و محیط کاری پویا.",
			"exam": jsonx.M{"on": i == 0, "count": 8, "minutes": 20, "intro": "آزمون کوتاه آشنایی", "pool": qa, "grades": grades}}
		if err := exec(ctx, `INSERT INTO recruit_jobs (id, data, created_at) VALUES ($1,$2::jsonb,$3)`, jsonx.Str(job, "id"), jsonx.Encode(job), ago(24*(4+i*5))); err != nil {
			return err
		}
	}

	// ---------------------------------------------------------------- campaigns
	camps := []jsonx.M{
		{"id": "demo-camp-1", "name": "پیامک معرفی سامانه به مشتریان قدیمی", "type": "پیامک", "kind": "MESSAGE", "status": "ACTIVE", "ownerName": nm("demo-sales4"), "startDate": day(now.AddDate(0, 0, -10)), "endDate": day(now.AddDate(0, 0, 20)),
			"budget": 8000000, "targetSize": 150, "sent": 96, "responses": 14, "module": "CUSTOMERS", "frequency": "DAILY", "perDay": 10, "startHour": "10:00", "skipHolidays": true,
			"tasks": []any{map[string]any{"id": "t1", "channel": "SMS", "text": "سلام، نسخهٔ جدید سامانه هورمند با امکانات تازه آماده است. برای دمو رایگان پاسخ دهید."}}},
		{"id": "demo-camp-2", "name": "نظرسنجی رضایت از پشتیبانی", "type": "نظرسنجی", "kind": "SURVEY", "status": "ACTIVE", "ownerName": nm("demo-hr3"), "startDate": day(now.AddDate(0, 0, -5)), "endDate": day(now.AddDate(0, 0, 25)),
			"responses": 37, "satisfaction": 4.3, "questions": []any{map[string]any{"id": "q1", "text": "از سرعت پاسخ‌گویی پشتیبانی چقدر راضی بودید؟", "type": "RATING"}, map[string]any{"id": "q2", "text": "پیشنهاد شما برای بهبود چیست؟", "type": "TEXT"}}},
		{"id": "demo-camp-3", "name": "جشنوارهٔ پایان سال – تخفیف تمدید پشتیبانی", "type": "تخفیف", "kind": "CAMPAIGN", "status": "PLANNING", "ownerName": nm("demo-sales"), "startDate": day(now.AddDate(0, 0, 8)), "endDate": day(now.AddDate(0, 0, 38)),
			"expectedClose": day(now.AddDate(0, 0, 40)), "product": "پشتیبانی سالانه", "expectedCost": 12000000, "expectedReceived": 90000000, "expectedRoi": 650, "targetSize": 80, "goal": "افزایش تمدید قراردادهای پشتیبانی",
			"audience": "مشتریان با قرارداد در حال پایان", "discountOn": true, "discountPercent": 10},
		{"id": "demo-camp-4", "name": "وبینار آموزشی خودکارسازی فروش", "type": "رویداد", "kind": "CAMPAIGN", "status": "COMPLETE", "ownerName": nm("demo-sales4"), "startDate": day(now.AddDate(0, 0, -45)), "endDate": day(now.AddDate(0, 0, -40)),
			"expectedClose": day(now.AddDate(0, 0, -30)), "product": "سامانه CRM", "expectedCost": 6000000, "actualCost": 5400000, "expectedReceived": 60000000, "actualReceived": 72000000, "expectedRoi": 900, "targetSize": 120, "sent": 120, "responses": 48},
	}
	for _, c := range camps {
		c["createdById"], c["createdByName"], c["createdAt"], c["updatedAt"] = ceo, nm(ceo), iso(ago(24*15)), iso(ago(24))
		if err := exec(ctx, `INSERT INTO campaigns (id, data, created_at) VALUES ($1,$2::jsonb,$3)`, jsonx.Str(c, "id"), jsonx.Encode(c), ago(24*15)); err != nil {
			return err
		}
	}
	_ = strings.TrimSpace
	if err := addFill2(ctx, now, by); err != nil {
		return err
	}
	return addFill3(ctx, now, by)
}
