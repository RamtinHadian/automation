package demo

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"time"

	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

type pair struct{ id, name string }

// qpairs: two text columns of every row
func qpairs(ctx context.Context, sql string) ([]pair, error) {
	rs, err := store.Pool.Query(ctx, sql)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	var out []pair
	for rs.Next() {
		var a, b string
		if rs.Scan(&a, &b) == nil {
			out = append(out, pair{a, b})
		}
	}
	return out, rs.Err()
}

// Demo only (second part): scanned letters, job applicants with exam results, exam attempts, product photos, messenger inbox, deadlines and call transcripts.

func scanPNG(seed int) []byte {
	w, h := 620, 860
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(img, img.Bounds(), &image.Uniform{color.RGBA{250, 248, 244, 255}}, image.Point{}, draw.Src)
	ink := color.RGBA{70, 62, 58, 255}
	soft := color.RGBA{185, 178, 170, 255}
	rect := func(x0, y0, x1, y1 int, c color.RGBA) {
		draw.Draw(img, image.Rect(x0, y0, x1, y1), &image.Uniform{c}, image.Point{}, draw.Src)
	}
	rect(40, 40, 580, 44, ink)
	rect(430, 70, 580, 84, ink) // the letter number / date block
	rect(460, 96, 580, 106, soft)
	rect(60, 150, 340, 166, ink) // the subject
	for y := 220; y < 640; y += 26 {
		end := 560 - (y*seed)%140
		rect(60, y, end, y+7, soft)
	}
	rect(60, 660, 220, 668, soft)
	rect(380, 700, 540, 770, color.RGBA{200, 70, 60, 120}) // a stamp
	rect(380, 700, 540, 704, color.RGBA{200, 70, 60, 255})
	rect(380, 766, 540, 770, color.RGBA{200, 70, 60, 255})
	rect(40, 810, 580, 814, ink)
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func photoPNG(i int) []byte {
	w, h := 480, 360
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	base := []color.RGBA{{110, 27, 27, 255}, {29, 78, 216, 255}, {22, 101, 52, 255}, {124, 58, 237, 255}, {180, 83, 9, 255}, {14, 116, 144, 255}}[i%6]
	for y := 0; y < h; y++ {
		k := float64(y) / float64(h)
		c := color.RGBA{uint8(float64(base.R)*(1-0.5*k) + 255*0.5*k), uint8(float64(base.G)*(1-0.5*k) + 255*0.5*k), uint8(float64(base.B)*(1-0.5*k) + 255*0.5*k), 255}
		draw.Draw(img, image.Rect(0, y, w, y+1), &image.Uniform{c}, image.Point{}, draw.Src)
	}
	white := color.RGBA{255, 255, 255, 235}
	draw.Draw(img, image.Rect(150, 90, 330, 250), &image.Uniform{white}, image.Point{}, draw.Src) // the product box
	draw.Draw(img, image.Rect(170, 112, 310, 128), &image.Uniform{base}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(170, 142, 280, 152), &image.Uniform{color.RGBA{190, 190, 190, 255}}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(170, 166, 260, 176), &image.Uniform{color.RGBA{190, 190, 190, 255}}, image.Point{}, draw.Src)
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func addFill2(ctx context.Context, now time.Time, by map[string]account) error {
	ago := func(h int) time.Time { return now.Add(-time.Duration(h) * time.Hour) }
	nm := func(id string) string { return by[id].Name }
	dir := os.Getenv("FILES_DIR")
	if dir == "" {
		dir = "/files"
	}
	_ = os.MkdirAll(dir, 0o755)

	// ---- scanned files on the incoming letters
	for i := 1; i <= 6; i++ {
		id := fmt.Sprintf("demo-in-%d", i)
		data := scanPNG(i + 3)
		if err := os.WriteFile(filepath.Join(dir, "in-"+id+"-1.scan"), data, 0o644); err != nil {
			continue // a read-only disk: the letters simply stay without a scan
		}
		file := map[string]any{"id": "1", "name": fmt.Sprintf("scan-%s.png", id), "type": "image/png", "size": len(data), "originalSize": len(data), "hasThumb": false}
		if err := exec(ctx, `UPDATE incoming_letters SET data = jsonb_set(jsonb_set(data, '{files}', $2::jsonb), '{hasFile}', 'true'::jsonb) WHERE id = $1`, id, jsonx.Encode([]any{file})); err != nil {
			return err
		}
	}

	// ---- product photos
	rows, err := qpairs(ctx, `SELECT id, COALESCE(data->>'title','') FROM wh_products ORDER BY code`)
	if err == nil {
		for i, r := range rows {
			if err := exec(ctx, `INSERT INTO wh_product_images (id, n, mime, data, updated_at) VALUES ($1, 0, 'image/png', $2, now())`, r.id, photoPNG(i)); err != nil {
				return err
			}
		}
	}

	// ---- exam attempts (results) for the demo exam and the applicants
	qrows, err := qpairs(ctx, `SELECT id, data::text FROM exam_questions ORDER BY id`)
	if err != nil {
		return err
	}
	qdocs := []any{}
	correct := map[string]int{}
	for _, q := range qrows {
		d := jsonx.Decode([]byte(q.name))
		qdocs = append(qdocs, d)
		for k, o := range jsonx.Arr(d, "options") {
			if om, ok := o.(map[string]any); ok && jsonx.Bool(om, "correct") {
				correct[q.id] = k
			}
		}
	}
	grade := func(p float64) (string, string) {
		switch {
		case p >= 85:
			return "A", "عالی"
		case p >= 70:
			return "B", "خوب"
		case p >= 50:
			return "C", "قابل قبول"
		}
		return "D", "نیازمند آموزش"
	}
	attempt := func(wrong int, who, name string, at time.Time) jsonx.M {
		ans := jsonx.M{}
		earned := 0.0
		for i, q := range qrows {
			a := correct[q.id]
			if i < wrong {
				a = (a + 1) % 4
			} else {
				earned++
			}
			ans[q.id] = a
		}
		max := float64(len(qrows))
		pct := float64(int(earned/max*1000)) / 10
		g, gl := grade(pct)
		return jsonx.M{"examId": "demo-exam-1", "userId": who, "userName": name, "questions": qdocs, "answers": ans, "submitted": true, "startedAt": iso(at.Add(-9 * time.Minute)),
			"submittedAt": iso(at), "earned": earned, "max": max, "pending": 0, "percent": pct, "grade": g, "gradeLabel": gl}
	}
	for i, u := range []string{"demo-sales", "demo-sales2", "demo-staff"} {
		att := attempt([]int{1, 3, 0}[i], u, nm(u), ago(30+i*20))
		if err := exec(ctx, `INSERT INTO exam_attempts (exam_id, user_id, data, submitted) VALUES ('demo-exam-1', $1, $2::jsonb, true)`, u, jsonx.Encode(att)); err != nil {
			return err
		}
	}

	// ---- applicants (with the exam result of the first job)
	type cand struct {
		name, father, nid, year, gender, mobile, city, edu, field, uni, exp, last, title, status string
		job                                                                                      int
		wrong                                                                                    int
		days                                                                                     int
	}
	jobs := []string{"کارشناس فروش سازمانی", "برنامه‌نویس وب (React و Go)", "کارشناس پشتیبانی مشتریان"}
	for i, c := range []cand{
		{"سعید مرادی", "حسن", "0012345678", "1375", "M", "09121110001", "تهران", "کارشناسی", "مدیریت بازرگانی", "دانشگاه تهران", "۳", "شرکت آرین تجارت", "کارشناس فروش", "INTERVIEW", 0, 1, 2},
		{"نرگس رحیمی", "علی", "0023456789", "1378", "F", "09121110002", "کرج", "کارشناسی", "مهندسی صنایع", "دانشگاه شریف", "۲", "گروه صنعتی سپهر", "کارشناس بازاریابی", "SHORTLIST", 0, 0, 3},
		{"پوریا کاظمی", "رضا", "0034567890", "1380", "M", "09121110003", "تهران", "کارشناسی", "مهندسی کامپیوتر", "دانشگاه علم و صنعت", "۱", "استارتاپ نوین", "برنامه‌نویس", "NEW", 1, -1, 1},
		{"مریم صادقی", "محمود", "0045678901", "1376", "F", "09121110004", "اصفهان", "کارشناسی ارشد", "مهندسی نرم‌افزار", "دانشگاه اصفهان", "۵", "شرکت دیجی‌نت", "توسعه‌دهندهٔ ارشد", "OFFER", 1, -1, 6},
		{"امیرحسین نظری", "جواد", "0056789012", "1382", "M", "09121110005", "اصفهان", "کاردانی", "فناوری اطلاعات", "دانشگاه جامع علمی‌کاربردی", "۱", "فروشگاه رایانه", "پشتیبان", "NEW", 2, -1, 1},
		{"لیلا اکبری", "ناصر", "0067890123", "1379", "F", "09121110006", "تهران", "کارشناسی", "علوم کامپیوتر", "دانشگاه الزهرا", "۲", "مرکز تماس پارسیان", "کارشناس پشتیبانی", "REJECTED", 2, -1, 9},
	} {
		at := ago(24 * c.days)
		form := jsonx.M{"fullName": c.name, "fatherName": c.father, "nationalId": c.nid, "birthYear": c.year, "gender": c.gender, "mobile": c.mobile, "city": c.city, "education": c.edu, "field": c.field,
			"university": c.uni, "experienceYears": c.exp, "lastEmployer": c.last, "lastTitle": c.title, "email": fmt.Sprintf("applicant%d@example.com", i+1)}
		doc := jsonx.M{"id": fmt.Sprintf("demo-cand-%d", i+1), "token": fmt.Sprintf("demotoken%02d", i+1), "jobId": fmt.Sprintf("demo-job-%d", c.job+1), "jobTitle": jobs[c.job], "form": form, "status": c.status,
			"createdAt": iso(at), "history": []any{map[string]any{"at": iso(at), "by": "متقاضی", "action": "ثبت درخواست"}}}
		if c.wrong >= 0 {
			att := attempt(c.wrong, "", c.name, at.Add(40*time.Minute))
			delete(att, "userId")
			att["state"] = "done"
			doc["exam"] = att
			if c.status == "NEW" {
				doc["status"] = "EXAMINED"
			}
		}
		if err := exec(ctx, `INSERT INTO recruit_candidates (id, job_id, token, data, created_at) VALUES ($1,$2,$3,$4::jsonb,$5)`, jsonx.Str(doc, "id"), jsonx.Str(doc, "jobId"), jsonx.Str(doc, "token"), jsonx.Encode(doc), at); err != nil {
			return err
		}
	}

	// ---- the messenger inbox (customers writing in Telegram / Bale)
	cust, err := qpairs(ctx, `SELECT id, COALESCE(data->>'name','') FROM crm_customers ORDER BY id LIMIT 6`)
	if err == nil {
		type msg struct {
			ch, dir, text string
			h             int
			read          bool
		}
		scripts := [][]msg{
			{{"telegram", "in", "سلام، وقت بخیر. برای ۲۰ کاربر قیمت سامانه را می‌خواستم.", 30, true}, {"telegram", "out", "سلام، ممنون از پیام شما. پیش‌فاکتور تا امروز عصر ارسال می‌شود.", 29, true}, {"telegram", "in", "ممنون، لطفاً ماژول انبار هم لحاظ شود.", 3, false}},
			{{"bale", "in", "سلام، فاکتور ماه قبل را دوباره می‌فرستید؟", 8, false}},
			{{"telegram", "in", "امکان تماس تلفنی برای هماهنگی نصب هست؟", 52, true}, {"telegram", "out", "بله، فردا ساعت ۱۰ با شما تماس می‌گیریم.", 51, true}},
			{{"bale", "in", "گارانتی دستگاه چاپگر تا چه تاریخی است؟", 5, false}, {"bale", "out", "بررسی می‌کنم و همین‌جا اعلام می‌کنم.", 4, true}},
			{{"telegram", "in", "دمو سامانه را کی می‌شود دید؟", 70, true}},
		}
		for ci, c := range cust {
			if ci >= len(scripts) {
				break
			}
			for mi, m := range scripts[ci] {
				sender := c.name
				if m.dir == "out" {
					sender = nm("demo-sales")
				}
				if err := exec(ctx, `INSERT INTO inbox_messages (id, created_at, channel, chat_id, customer_id, customer_name, owner_id, direction, sender, text, read) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
					fmt.Sprintf("demo-inb-%d-%d", ci, mi), ago(m.h), m.ch, fmt.Sprintf("90000%d", ci), c.id, c.name, "demo-sales", m.dir, sender, m.text, m.read); err != nil {
					return err
				}
			}
		}
	}

	// ---- the calendar of deadlines (insurance, licences, contracts…)
	for i, d := range []struct {
		title, cat, note string
		days             int
	}{
		{"تمدید بیمهٔ دفتر مرکزی", "بیمه", "با کارگزار بیمه هماهنگ شود.", 6},
		{"پایان اعتبار گواهی SSL سایت", "فناوری", "پیش از انقضا تمدید شود.", 12},
		{"ارائهٔ اظهارنامهٔ مالیات بر ارزش افزوده", "مالیاتی", "مدارک فصل آماده و ثبت شود.", 18},
		{"تمدید قرارداد اجارهٔ دفتر اصفهان", "قرارداد", "مذاکره با مالک انجام شود.", 33},
		{"تمدید پروانهٔ کسب", "مجوز", "", 47},
		{"پرداخت قسط وام بانکی", "مالی", "از حساب جاری.", 3},
		{"بازرسی ایمنی و آتش‌نشانی", "ایمنی", "کپسول‌ها شارژ شود.", 25},
	} {
		day := now.AddDate(0, 0, d.days)
		doc := jsonx.M{"id": fmt.Sprintf("demo-dl-%d", i+1), "title": d.title, "category": d.cat, "date": day.In(tehran).Format("2006-01-02"), "time": "09:00", "warnDays": []any{7, 1, 0}, "note": d.note, "reminderIds": []any{}, "updatedAt": iso(ago(24))}
		if err := exec(ctx, `INSERT INTO reminder_deadlines (id, user_id, data) VALUES ($1, 'demo-ceo', $2::jsonb)`, jsonx.Str(doc, "id"), jsonx.Encode(doc)); err != nil {
			return err
		}
	}

	// ---- call transcripts (the text under a recorded call)
	calls, err := qpairs(ctx, `SELECT id, '' FROM voip_calls WHERE duration_sec > 40 ORDER BY started_at DESC LIMIT 4`)
	if err == nil {
		texts := []string{
			"سلام وقت بخیر، از شرکت هورمند تماس می‌گیرم. پیش‌فاکتوری که هفتهٔ پیش فرستادیم را بررسی کردید؟ — بله، قیمت‌ها مناسب است ولی دربارهٔ زمان نصب سؤال داشتم. — نصب حداکثر سه روز کاری انجام می‌شود. — پس هفتهٔ آینده هماهنگ کنید.",
			"سلام، من مشکلی در ورود به سامانه دارم. — لطفاً نام کاربری‌تان را بفرمایید. — کد پرسنلی من است. — رمز عبور را برایتان بازنشانی کردم، دوباره امتحان کنید. — ممنون، حل شد.",
			"سلام، برای تمدید قرارداد پشتیبانی تماس گرفتم. — قرارداد شما سی روز دیگر تمام می‌شود، با ده درصد تخفیف می‌توانید تمدید کنید. — لطفاً پیشنهاد را ایمیل کنید.",
			"سلام، دستگاه ارسالی هنوز نرسیده است. — پیگیری می‌کنم و تا ظهر نتیجه را اعلام می‌کنم. — متشکرم.",
		}
		for i, c := range calls {
			if err := exec(ctx, `INSERT INTO voip_transcripts (call_id, status, text, error, model, updated_at) VALUES ($1,'done',$2,'','demo-whisper',now())`, c.id, texts[i%len(texts)]); err != nil {
				return err
			}
		}
	}
	return nil
}
