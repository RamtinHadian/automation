package api

import (
	"context"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// Recruitment («استخدام»): job openings with a public page, an application form, an online exam on a page of its own and the whole
// pipeline for the HR people: every applicant with the form, the résumé, the exam result and grade, a rating, notes, an interview and a decision.
// The exam draws its questions from the same question bank as the staff exams (examScore / grades are shared).

var recruitStatuses = map[string]string{
	"NEW": "تازه", "EXAMINED": "آزمون داده", "SHORTLIST": "فهرست کوتاه", "INTERVIEW": "مصاحبه", "OFFER": "پیشنهاد کار", "HIRED": "استخدام شد", "REJECTED": "رد شد",
}

func recruitManager(me auth.User) bool {
	return examManager(me) || jsonx.Bool(me.M, "canRecruit")
}

func recruitManagerIDs(r *http.Request) []string {
	rows, err := store.Pool.Query(r.Context(), `SELECT id FROM users WHERE COALESCE(data->>'isActive','true') <> 'false' AND (data->>'role' = 'SUPER_ADMIN' OR data->>'canSignOfficialLetters' = 'true' OR data->>'canRecruit' = 'true')`)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			out = append(out, id)
		}
	}
	return out
}

// ---------- the jobs (HR people) ----------

func recruitCleanJob(b jsonx.M, id string, old jsonx.M) jsonx.M {
	ex := jsonx.Sub(b, "exam")
	exam := jsonx.M{
		"on":      jsonx.Bool(ex, "on"),
		"count":   jsonx.Int(ex, "count"),
		"minutes": jsonx.Int(ex, "minutes"),
		"intro":   clean(jsonx.Str(ex, "intro"), 1000),
		"pool":    jsonx.Strings(ex, "pool"),
		"grades":  jsonx.Arr(ex, "grades"),
	}
	if exam["count"].(int) < 0 {
		exam["count"] = 0
	}
	if m := exam["minutes"].(int); m < 0 || m > 600 {
		exam["minutes"] = 0
	}
	st := "OPEN"
	if jsonx.Str(b, "status") == "CLOSED" {
		st = "CLOSED"
	}
	key := jsonx.Str(old, "key")
	if key == "" {
		key = randomHex(5)
	}
	created := jsonx.Str(old, "createdAt")
	if created == "" {
		created = nowISO()
	}
	return jsonx.M{
		"id": id, "key": key, "status": st, "createdAt": created,
		"title":        clean(jsonx.Str(b, "title"), 120),
		"department":   clean(jsonx.Str(b, "department"), 80),
		"location":     clean(jsonx.Str(b, "location"), 80),
		"type":         clean(jsonx.Str(b, "type"), 40),
		"openings":     jsonx.Int(b, "openings"),
		"salaryNote":   clean(jsonx.Str(b, "salaryNote"), 120),
		"description":  clean(jsonx.Str(b, "description"), 4000),
		"requirements": clean(jsonx.Str(b, "requirements"), 4000),
		"benefits":     clean(jsonx.Str(b, "benefits"), 2000),
		"exam":         exam,
	}
}

func recruitJobs(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	raw, _ := store.RawList(r.Context(), `SELECT data FROM recruit_jobs ORDER BY created_at DESC`)
	out := []any{}
	for _, b := range raw {
		out = append(out, jsonx.Decode(b))
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"jobs": out})
}

func recruitJobPut(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	var oldRaw []byte
	_ = store.Pool.QueryRow(r.Context(), `SELECT data FROM recruit_jobs WHERE id = $1`, id).Scan(&oldRaw)
	job := recruitCleanJob(body, id, jsonx.Decode(oldRaw))
	if jsonx.Str(job, "title") == "" {
		httpx.Error(w, http.StatusBadRequest, "عنوان شغل را بنویسید.")
		return
	}
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO recruit_jobs (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`, id, jsonx.Encode(job)); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, job)
}

func recruitJobDelete(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	var n int
	_ = store.Pool.QueryRow(r.Context(), `SELECT count(*) FROM recruit_candidates WHERE job_id = $1`, id).Scan(&n)
	if n > 0 {
		httpx.Error(w, http.StatusConflict, "این شغل متقاضی دارد و حذف نمی‌شود؛ آن را «بسته» کنید.")
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM recruit_jobs WHERE id = $1`, id)
	httpx.OK(w)
}

// ---------- the applicants (HR people) ----------

func recruitCandidates(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	raw, _ := store.RawList(r.Context(), `SELECT data FROM recruit_candidates ORDER BY created_at DESC LIMIT 2000`)
	out := []any{}
	for _, b := range raw {
		c := jsonx.Decode(b)
		delete(c, "token")
		if ex := jsonx.Sub(c, "exam"); len(ex) > 0 { // the list carries only the numbers; the answers are opened one by one
			c["exam"] = map[string]any{"state": jsonx.Str(ex, "state"), "percent": ex["percent"], "grade": ex["grade"], "gradeLabel": ex["gradeLabel"], "pending": ex["pending"], "submittedAt": ex["submittedAt"], "late": ex["late"]}
		}
		out = append(out, c)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"candidates": out})
}

func recruitLoad(r *http.Request, id string) (jsonx.M, bool) {
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM recruit_candidates WHERE id = $1`, id).Scan(&raw) != nil {
		return nil, false
	}
	return jsonx.Decode(raw), true
}

func recruitSave(r *http.Request, c jsonx.M) error {
	_, err := store.Pool.Exec(r.Context(), `UPDATE recruit_candidates SET data = $2::jsonb WHERE id = $1`, jsonx.Str(c, "id"), jsonx.Encode(c))
	return err
}

func recruitCandidateGet(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	c, ok := recruitLoad(r, r.PathValue("id"))
	if !ok {
		httpx.Error(w, http.StatusNotFound, "متقاضی پیدا نشد.")
		return
	}
	delete(c, "token")
	httpx.JSON(w, http.StatusOK, c)
}

func recruitHistory(c jsonx.M, me auth.User, action, note string) {
	e := map[string]any{"at": nowISO(), "by": me.Name(), "action": action}
	if note != "" {
		e["note"] = clean(note, 300)
	}
	c["history"] = append(jsonx.Arr(c, "history"), e)
}

// POST /api/recruit/candidates/{id}/update {status, rating, interview:{at,place,note}, note}
func recruitCandidateUpdate(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !recruitManager(me) {
		httpx.Forbidden(w)
		return
	}
	c, ok := recruitLoad(r, r.PathValue("id"))
	if !ok {
		httpx.Error(w, http.StatusNotFound, "متقاضی پیدا نشد.")
		return
	}
	body, ok2 := httpx.ReadBody(w, r)
	if !ok2 {
		return
	}
	if s := jsonx.Str(body, "status"); s != "" && s != jsonx.Str(c, "status") {
		if _, known := recruitStatuses[s]; !known {
			httpx.Error(w, http.StatusBadRequest, "وضعیت نادرست است.")
			return
		}
		c["status"] = s
		recruitHistory(c, me, "status:"+s, jsonx.Str(body, "statusNote"))
	}
	if body["rating"] != nil {
		n := jsonx.Int(body, "rating")
		if n < 0 {
			n = 0
		}
		if n > 5 {
			n = 5
		}
		c["rating"] = n
	}
	if iv, has := body["interview"].(map[string]any); has {
		c["interview"] = map[string]any{"at": clean(jsonx.Str(iv, "at"), 40), "place": clean(jsonx.Str(iv, "place"), 160), "note": clean(jsonx.Str(iv, "note"), 400)}
		recruitHistory(c, me, "interview", jsonx.Str(iv, "at"))
	}
	if t := strings.TrimSpace(jsonx.Str(body, "note")); t != "" {
		c["notes"] = append(jsonx.Arr(c, "notes"), map[string]any{"at": nowISO(), "by": me.Name(), "text": clean(t, 1500)})
	}
	if err := recruitSave(r, c); err != nil {
		internalError(w)
		return
	}
	delete(c, "token")
	httpx.JSON(w, http.StatusOK, c)
}

// POST /api/recruit/candidates/{id}/grade {manual:{qid: points|null}, managerNote}
func recruitCandidateGrade(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !recruitManager(me) {
		httpx.Forbidden(w)
		return
	}
	c, ok := recruitLoad(r, r.PathValue("id"))
	if !ok {
		httpx.Error(w, http.StatusNotFound, "متقاضی پیدا نشد.")
		return
	}
	body, ok2 := httpx.ReadBody(w, r)
	if !ok2 {
		return
	}
	att := jsonx.Sub(c, "exam")
	if jsonx.Str(att, "state") != "done" {
		httpx.Error(w, http.StatusConflict, "این متقاضی هنوز آزمون را تمام نکرده است.")
		return
	}
	manual := jsonx.Sub(att, "manual")
	for k, v := range jsonx.Sub(body, "manual") {
		if v == nil {
			delete(manual, k)
			continue
		}
		manual[k] = examNum(v)
	}
	att["manual"] = manual
	job := recruitJobDoc(r, jsonx.Str(c, "jobId"))
	examScore(att, jsonx.Sub(job, "exam"))
	c["exam"] = att
	if err := recruitSave(r, c); err != nil {
		internalError(w)
		return
	}
	delete(c, "token")
	httpx.JSON(w, http.StatusOK, c)
}

func recruitJobDoc(r *http.Request, id string) jsonx.M {
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM recruit_jobs WHERE id = $1`, id).Scan(&raw) != nil {
		return jsonx.M{}
	}
	return jsonx.Decode(raw)
}

func recruitCandidateDelete(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM recruit_files WHERE candidate_id = $1`, id)
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM recruit_candidates WHERE id = $1`, id)
	httpx.OK(w)
}

func recruitResume(w http.ResponseWriter, r *http.Request) {
	if !recruitManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	var name, mime string
	var b []byte
	if store.Pool.QueryRow(r.Context(), `SELECT name, mime, data FROM recruit_files WHERE candidate_id = $1 ORDER BY created_at DESC LIMIT 1`, r.PathValue("id")).Scan(&name, &mime, &b) != nil {
		httpx.Error(w, http.StatusNotFound, "رزومه‌ای پیوست نشده است.")
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Disposition", "inline; filename*=UTF-8''"+url.PathEscape(name))
	w.Header().Set("Cache-Control", "private, max-age=60")
	_, _ = w.Write(b)
}

// ---------- the public side (nobody is logged in) ----------

func recruitPublicJob(j jsonx.M) map[string]any {
	ex := jsonx.Sub(j, "exam")
	return map[string]any{
		"key": jsonx.Str(j, "key"), "title": jsonx.Str(j, "title"), "department": jsonx.Str(j, "department"), "location": jsonx.Str(j, "location"),
		"type": jsonx.Str(j, "type"), "openings": j["openings"], "description": jsonx.Str(j, "description"),
		"requirements": jsonx.Str(j, "requirements"), "benefits": jsonx.Str(j, "benefits"), "hasExam": jsonx.Bool(ex, "on"), "examMinutes": ex["minutes"],
	}
}

func recruitPublicList(w http.ResponseWriter, r *http.Request) {
	raw, _ := store.RawList(r.Context(), `SELECT data FROM recruit_jobs WHERE data->>'status' = 'OPEN' ORDER BY created_at DESC`)
	out := []any{}
	for _, b := range raw {
		out = append(out, recruitPublicJob(jsonx.Decode(b)))
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"jobs": out})
}

func recruitJobByKey(r *http.Request, key string) (jsonx.M, bool) {
	var raw []byte
	if key == "" || store.Pool.QueryRow(r.Context(), `SELECT data FROM recruit_jobs WHERE data->>'key' = $1`, key).Scan(&raw) != nil {
		return nil, false
	}
	return jsonx.Decode(raw), true
}

// recruitFormCfg is what the console decided about the application form (form id «recruit»): fields hidden and fields required (nil = the default list)
func recruitFormCfg(ctx context.Context) map[string]any {
	c := jsonx.Sub(jsonx.Sub(mainSettings(ctx), "formConfig"), "recruit")
	out := map[string]any{"hidden": jsonx.Strings(c, "hidden")}
	if _, has := c["required"]; has {
		out["required"] = jsonx.Strings(c, "required")
	}
	return out
}

func recruitPublicOne(w http.ResponseWriter, r *http.Request) {
	j, ok := recruitJobByKey(r, r.PathValue("key"))
	if !ok || jsonx.Str(j, "status") != "OPEN" {
		httpx.Error(w, http.StatusNotFound, "این موقعیت شغلی بسته شده یا وجود ندارد.")
		return
	}
	pj := recruitPublicJob(j)
	pj["form"] = recruitFormCfg(r.Context())
	httpx.JSON(w, http.StatusOK, pj)
}

var recruitFormKeys = []string{"fullName", "fatherName", "nationalId", "birthYear", "gender", "marital", "mobile", "phone", "email", "city", "address", "education", "field", "university", "gpa", "military", "experienceYears", "lastEmployer", "lastTitle", "lastSalary", "experience", "skills", "languages", "software", "expectedSalary", "availability", "referral", "about", "linkedin"}

// POST /api/public/jobs/{key}/apply {fields:{...}, trap}
func recruitApply(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	if jsonx.Str(body, "trap") != "" {
		httpx.OK(w)
		return
	}
	if leadLimited(httpx.ClientIP(r), "job-"+key) {
		httpx.Error(w, http.StatusTooManyRequests, "درخواست‌ها زیاد است؛ کمی بعد دوباره امتحان کنید.")
		return
	}
	job, okJob := recruitJobByKey(r, key)
	if !okJob || jsonx.Str(job, "status") != "OPEN" {
		httpx.Error(w, http.StatusNotFound, "این موقعیت شغلی بسته شده یا وجود ندارد.")
		return
	}
	in := jsonx.Sub(body, "fields")
	form := jsonx.M{}
	for _, k := range recruitFormKeys {
		long := 200
		if k == "experience" || k == "skills" || k == "about" || k == "address" {
			long = 2000
		}
		if v := strings.TrimSpace(clean(jsonx.Str(in, k), long)); v != "" {
			form[k] = v
		}
	}
	form["mobile"] = digitsOnly(jsonx.Str(form, "mobile"))
	for _, k := range []string{"nationalId", "birthYear", "phone"} {
		if v := jsonx.Str(form, k); v != "" {
			form[k] = digitsOnly(v)
		}
	}
	if len([]rune(jsonx.Str(form, "fullName"))) < 3 {
		httpx.Error(w, http.StatusBadRequest, "نام و نام خانوادگی را کامل بنویسید.")
		return
	}
	if m := jsonx.Str(form, "mobile"); len(m) != 11 || !strings.HasPrefix(m, "09") {
		httpx.Error(w, http.StatusBadRequest, "شمارهٔ موبایل باید ۱۱ رقم و با ۰۹ شروع شود.")
		return
	}
	if g := jsonx.Str(form, "gender"); g != "" && g != "F" && g != "M" {
		httpx.Error(w, http.StatusBadRequest, "جنسیت را انتخاب کنید.")
		return
	}
	if v := jsonx.Str(form, "nationalId"); v != "" && len(v) != 10 {
		httpx.Error(w, http.StatusBadRequest, "کد ملی باید ۱۰ رقم باشد.")
		return
	}
	jobID := jsonx.Str(job, "id")
	hasExam := jsonx.Bool(jsonx.Sub(job, "exam"), "on")
	// the same person applying again for the same job gets his own application back (and goes on with the exam)
	var oldRaw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM recruit_candidates WHERE job_id = $1 AND data->'form'->>'mobile' = $2`, jobID, jsonx.Str(form, "mobile")).Scan(&oldRaw) == nil {
		old := jsonx.Decode(oldRaw)
		httpx.JSON(w, http.StatusOK, map[string]any{"token": jsonx.Str(old, "token"), "hasExam": hasExam, "examDone": jsonx.Str(jsonx.Sub(old, "exam"), "state") == "done", "again": true})
		return
	}
	id := "cand-" + randomHex(6)
	token := randomHex(12)
	c := jsonx.M{"id": id, "token": token, "jobId": jobID, "jobTitle": jsonx.Str(job, "title"), "form": form, "status": "NEW", "createdAt": nowISO(), "history": []any{map[string]any{"at": nowISO(), "by": "متقاضی", "action": "applied"}}}
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO recruit_candidates (id, job_id, token, data) VALUES ($1, $2, $3, $4::jsonb)`, id, jobID, token, jsonx.Encode(c)); err != nil {
		internalError(w)
		return
	}
	notify.Notify(r.Context(), recruitManagerIDs(r), notify.Note{Kind: "file", Label: "استخدام", Title: "متقاضی تازه برای «" + jsonx.Str(job, "title") + "»: " + jsonx.Str(form, "fullName"), Ref: jsonx.M{"type": "recruit", "id": id}}, "")
	httpx.JSON(w, http.StatusOK, map[string]any{"token": token, "hasExam": hasExam, "examDone": false})
}

func recruitByToken(r *http.Request, token string) (jsonx.M, bool) {
	var raw []byte
	if token == "" || store.Pool.QueryRow(r.Context(), `SELECT data FROM recruit_candidates WHERE token = $1`, token).Scan(&raw) != nil {
		return nil, false
	}
	return jsonx.Decode(raw), true
}

// POST /api/public/recruit/resume/{token}?name=  (the résumé: PDF or picture, up to 6 MB)
func recruitResumeAdd(w http.ResponseWriter, r *http.Request) {
	c, ok := recruitByToken(r, r.PathValue("token"))
	if !ok {
		httpx.Error(w, http.StatusNotFound, "پیدا نشد.")
		return
	}
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 6<<20))
	if err != nil || len(b) < 16 {
		httpx.Error(w, http.StatusBadRequest, "فایل خالی است یا از ۶ مگابایت بیشتر است.")
		return
	}
	mime, okType := minutesScanKind(b)
	if !okType {
		httpx.Error(w, http.StatusBadRequest, "فقط PDF یا تصویر (JPG، PNG، WebP) پذیرفته می‌شود.")
		return
	}
	name := clean(r.URL.Query().Get("name"), 120)
	if n, e := url.QueryUnescape(name); e == nil {
		name = n
	}
	if name == "" {
		name = "رزومه"
	}
	id := jsonx.Str(c, "id")
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM recruit_files WHERE candidate_id = $1`, id)
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO recruit_files (id, candidate_id, name, mime, size, data) VALUES ($1, $2, $3, $4, $5, $6)`, "rf-"+randomHex(8), id, name, mime, len(b), b); err != nil {
		internalError(w)
		return
	}
	c["resume"] = map[string]any{"name": name, "mime": mime, "size": len(b)}
	_ = recruitSave(r, c)
	httpx.OK(w)
}

// GET /api/public/recruit/exam/{token}: the state of the exam and (when it can be taken) the questions, drawn once and kept
func recruitExamGet(w http.ResponseWriter, r *http.Request) {
	c, ok := recruitByToken(r, r.PathValue("token"))
	if !ok {
		httpx.Error(w, http.StatusNotFound, "این پیوند آزمون معتبر نیست.")
		return
	}
	job := recruitJobDoc(r, jsonx.Str(c, "jobId"))
	ex := jsonx.Sub(job, "exam")
	form := jsonx.Sub(c, "form")
	head := map[string]any{"name": jsonx.Str(form, "fullName"), "jobTitle": jsonx.Str(c, "jobTitle")}
	att := jsonx.Sub(c, "exam")
	if !jsonx.Bool(ex, "on") {
		head["state"] = "none"
		httpx.JSON(w, http.StatusOK, head)
		return
	}
	if jsonx.Str(att, "state") == "done" {
		head["state"] = "done"
		httpx.JSON(w, http.StatusOK, head)
		return
	}
	if len(jsonx.Arr(att, "questions")) == 0 {
		bank, _ := store.RawList(r.Context(), `SELECT data FROM exam_questions ORDER BY created_at`)
		pool := map[string]bool{}
		for _, p := range jsonx.Strings(ex, "pool") {
			pool[p] = true
		}
		gender := jsonx.Str(form, "gender")
		cands := []jsonx.M{}
		for _, b := range bank {
			q := jsonx.Decode(b)
			if len(pool) > 0 && !pool[jsonx.Str(q, "id")] {
				continue
			}
			if a := jsonx.Str(q, "audience"); a == "F" && gender != "F" || a == "M" && gender != "M" {
				continue
			}
			cands = append(cands, q)
		}
		rand.Shuffle(len(cands), func(i, j int) { cands[i], cands[j] = cands[j], cands[i] })
		if n := jsonx.Int(ex, "count"); n > 0 && n < len(cands) {
			cands = cands[:n]
		}
		if len(cands) == 0 {
			head["state"] = "none"
			httpx.JSON(w, http.StatusOK, head)
			return
		}
		snap := []any{}
		for _, q := range cands {
			snap = append(snap, q)
		}
		att = jsonx.M{"state": "running", "questions": snap, "startedAt": nowISO()}
		c["exam"] = att
		if err := recruitSave(r, c); err != nil {
			internalError(w)
			return
		}
	}
	head["state"] = "ready"
	head["title"] = "آزمون " + jsonx.Str(c, "jobTitle")
	head["intro"] = jsonx.Str(ex, "intro")
	head["minutes"] = ex["minutes"]
	head["questions"] = examPublicQuestions(jsonx.Arr(att, "questions"))
	if m := jsonx.Int(ex, "minutes"); m > 0 {
		if t, e := time.Parse(time.RFC3339, jsonx.Str(att, "startedAt")); e == nil {
			left := int(time.Until(t.Add(time.Duration(m) * time.Minute)).Seconds())
			if left < 0 {
				left = 0
			}
			head["remainingSec"] = left
		}
	}
	httpx.JSON(w, http.StatusOK, head)
}

// POST /api/public/recruit/exam/{token}/submit {answers}
func recruitExamSubmit(w http.ResponseWriter, r *http.Request) {
	c, ok := recruitByToken(r, r.PathValue("token"))
	if !ok {
		httpx.Error(w, http.StatusNotFound, "این پیوند آزمون معتبر نیست.")
		return
	}
	att := jsonx.Sub(c, "exam")
	if jsonx.Str(att, "state") != "running" {
		httpx.Error(w, http.StatusConflict, "این آزمون پیش‌تر ثبت شده یا هنوز شروع نشده است.")
		return
	}
	body, ok2 := httpx.ReadBody(w, r)
	if !ok2 {
		return
	}
	in := jsonx.Sub(body, "answers")
	// when the time is over the answers given so far are accepted, even if a required question is still empty
	timeUp := false
	if m := jsonx.Int(jsonx.Sub(recruitJobDoc(r, jsonx.Str(c, "jobId")), "exam"), "minutes"); m > 0 {
		if t, e := time.Parse(time.RFC3339, jsonx.Str(att, "startedAt")); e == nil && time.Since(t) >= time.Duration(m)*time.Minute-5*time.Second {
			timeUp = true
		}
	}
	cleaned := jsonx.M{}
	for _, q := range jsonx.Arr(att, "questions") {
		m, _ := q.(map[string]any)
		id := jsonx.Str(m, "id")
		v, has := in[id]
		empty := !has || v == nil || v == "" || func() bool { a, isArr := v.([]any); return isArr && len(a) == 0 }()
		if empty {
			if !jsonx.Bool(m, "optional") && !timeUp {
				httpx.Error(w, http.StatusBadRequest, "به همهٔ سؤال‌های اجباری پاسخ بدهید.")
				return
			}
			continue
		}
		switch jsonx.Str(m, "type") {
		case "SINGLE", "SCALE":
			if examIsNum(v) {
				cleaned[id] = examNum(v)
			}
		case "MULTI":
			if arr, isArr := v.([]any); isArr {
				nums := []any{}
				for _, x := range arr {
					if examIsNum(x) {
						nums = append(nums, examNum(x))
					}
				}
				cleaned[id] = nums
			}
		case "TEXT":
			if s, isStr := v.(string); isStr {
				rs := []rune(strings.TrimSpace(s))
				if len(rs) > 2000 {
					rs = rs[:2000]
				}
				cleaned[id] = string(rs)
			}
		}
	}
	att["answers"] = cleaned
	att["state"] = "done"
	att["submittedAt"] = nowISO()
	job := recruitJobDoc(r, jsonx.Str(c, "jobId"))
	ex := jsonx.Sub(job, "exam")
	if m := jsonx.Int(ex, "minutes"); m > 0 {
		if t, e := time.Parse(time.RFC3339, jsonx.Str(att, "startedAt")); e == nil && time.Since(t) > time.Duration(m)*time.Minute+90*time.Second {
			att["late"] = true
		}
	}
	examScore(att, ex)
	c["exam"] = att
	if jsonx.Str(c, "status") == "NEW" {
		c["status"] = "EXAMINED"
	}
	c["history"] = append(jsonx.Arr(c, "history"), map[string]any{"at": nowISO(), "by": "متقاضی", "action": "exam"})
	if err := recruitSave(r, c); err != nil {
		internalError(w)
		return
	}
	notify.Notify(r.Context(), recruitManagerIDs(r), notify.Note{Kind: "file", Label: "استخدام", Title: jsonx.Str(jsonx.Sub(c, "form"), "fullName") + " آزمون «" + jsonx.Str(c, "jobTitle") + "» را تمام کرد", Ref: jsonx.M{"type": "recruit", "id": jsonx.Str(c, "id")}}, "")
	httpx.OK(w)
}

func registerRecruit(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/recruit/jobs", auth.Require(recruitJobs))
	mux.HandleFunc("PUT /api/recruit/jobs/{id}", auth.Require(recruitJobPut))
	mux.HandleFunc("DELETE /api/recruit/jobs/{id}", auth.Require(recruitJobDelete))
	mux.HandleFunc("GET /api/recruit/candidates", auth.Require(recruitCandidates))
	mux.HandleFunc("GET /api/recruit/candidates/{id}", auth.Require(recruitCandidateGet))
	mux.HandleFunc("POST /api/recruit/candidates/{id}/update", auth.Require(recruitCandidateUpdate))
	mux.HandleFunc("POST /api/recruit/candidates/{id}/grade", auth.Require(recruitCandidateGrade))
	mux.HandleFunc("DELETE /api/recruit/candidates/{id}", auth.Require(recruitCandidateDelete))
	mux.HandleFunc("GET /api/recruit/candidates/{id}/resume", auth.Require(recruitResume))
	mux.HandleFunc("GET /api/public/jobs", recruitPublicList)
	mux.HandleFunc("GET /api/public/jobs/{key}", recruitPublicOne)
	mux.HandleFunc("POST /api/public/jobs/{key}/apply", recruitApply)
	mux.HandleFunc("POST /api/public/recruit/resume/{token}", recruitResumeAdd)
	mux.HandleFunc("GET /api/public/recruit/exam/{token}", recruitExamGet)
	mux.HandleFunc("POST /api/public/recruit/exam/{token}/submit", recruitExamSubmit)
}
