package api

import (
	"encoding/json"
	"math"
	"math/rand"
	"net/http"
	"sort"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// Staff exams («آزمون پرسنل»). The manager (the top administrator and the managing director) keeps a BANK of questions and starts an exam whenever he wants:
// he says how many questions each person gets (drawn at random from the whole bank or from the questions he picked) and who takes it. Until a person has
// finished the exam it is the first and only page he sees. A question can be meant for women or for men only (the gender is set on the user card) and can be
// optional / private. Every answer is kept with a copy of the questions as they were asked; the manager sees the answers, the score and the grade — the person
// himself never sees them.

func examManager(me auth.User) bool {
	return me.IsAdmin() || jsonx.Bool(me.M, "canSignOfficialLetters")
}

var examTypes = map[string]bool{"SINGLE": true, "MULTI": true, "TEXT": true, "SCALE": true}

func examNum(v any) float64 { return jsonx.Num(v) }

// examIsNum: a number as the JSON reader hands it over (json.Number, float64 or an integer)
func examIsNum(v any) bool {
	switch v.(type) {
	case json.Number, float64, int, int64:
		return true
	}
	return false
}

// ---------- the question bank ----------

func examCleanQuestion(b jsonx.M) (jsonx.M, string) {
	text := strings.TrimSpace(clean(jsonx.Str(b, "text"), 1000))
	if text == "" {
		return nil, "متن سؤال را بنویسید."
	}
	typ := jsonx.Str(b, "type")
	if !examTypes[typ] {
		typ = "SINGLE"
	}
	aud := jsonx.Str(b, "audience")
	if aud != "F" && aud != "M" {
		aud = "ALL"
	}
	points := examNum(b["points"])
	if points < 0 || points > 100 || math.IsNaN(points) {
		points = 1
	}
	if _, has := b["points"]; !has {
		points = 1
	}
	doc := jsonx.M{"text": text, "type": typ, "audience": aud, "points": points, "category": clean(jsonx.Str(b, "category"), 60), "optional": jsonx.Bool(b, "optional"), "sensitive": jsonx.Bool(b, "sensitive")}
	if typ == "SINGLE" || typ == "MULTI" {
		opts := []any{}
		correct := 0
		for _, o := range jsonx.Arr(b, "options") {
			m, _ := o.(map[string]any)
			t := strings.TrimSpace(clean(jsonx.Str(m, "text"), 200))
			if t == "" {
				continue
			}
			c := jsonx.Bool(m, "correct")
			if c {
				correct++
			}
			opts = append(opts, map[string]any{"text": t, "correct": c})
		}
		if len(opts) < 2 || len(opts) > 10 {
			return nil, "برای سؤال چندگزینه‌ای ۲ تا ۱۰ گزینه بنویسید."
		}
		if typ == "SINGLE" && correct > 1 {
			return nil, "در سؤال تک‌پاسخ فقط یک گزینه می‌تواند درست باشد."
		}
		doc["options"] = opts
	}
	return doc, ""
}

// GET /api/exams/questions
func examQuestionList(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	list, err := store.RawList(r.Context(), `SELECT data FROM exam_questions ORDER BY created_at`)
	if err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"questions": list})
}

// PUT /api/exams/questions/{id}
func examQuestionPut(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	if id == "" || len(id) > 64 {
		httpx.Error(w, http.StatusBadRequest, "شناسه نادرست است.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	doc, msg := examCleanQuestion(body)
	if msg != "" {
		httpx.Error(w, http.StatusBadRequest, msg)
		return
	}
	doc["id"] = id
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO exam_questions (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = $2::jsonb`, id, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

// DELETE /api/exams/questions/{id}
func examQuestionDelete(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	if _, err := store.Pool.Exec(r.Context(), `DELETE FROM exam_questions WHERE id = $1`, r.PathValue("id")); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

// ---------- the exams (rounds) ----------

var examDefaultGrades = []any{
	map[string]any{"min": 90, "code": "الف", "label": "عالی"},
	map[string]any{"min": 75, "code": "ب", "label": "خوب"},
	map[string]any{"min": 60, "code": "ج", "label": "متوسط"},
	map[string]any{"min": 40, "code": "د", "label": "ضعیف"},
	map[string]any{"min": 0, "code": "ه", "label": "نیازمند آموزش"},
}

func examGrades(exam jsonx.M) []map[string]any {
	src := jsonx.Arr(exam, "grades")
	if len(src) == 0 {
		src = examDefaultGrades
	}
	out := []map[string]any{}
	for _, g := range src {
		if m, ok := g.(map[string]any); ok {
			out = append(out, m)
		}
	}
	sort.Slice(out, func(i, j int) bool { return examNum(out[i]["min"]) > examNum(out[j]["min"]) })
	return out
}

func examGradeOf(exam jsonx.M, pct float64) (string, string) {
	gs := examGrades(exam)
	for _, g := range gs {
		if pct >= examNum(g["min"]) {
			return jsonx.Str(g, "code"), jsonx.Str(g, "label")
		}
	}
	if len(gs) > 0 {
		return jsonx.Str(gs[len(gs)-1], "code"), jsonx.Str(gs[len(gs)-1], "label")
	}
	return "", ""
}

// GET /api/exams
func examList(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	rows, err := store.Pool.Query(r.Context(), `SELECT e.data, (SELECT count(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.submitted), (SELECT count(*) FROM exam_attempts a WHERE a.exam_id = e.id) FROM exams e ORDER BY e.created_at DESC`)
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	out := []jsonx.M{}
	for rows.Next() {
		var raw []byte
		var done, started int
		if rows.Scan(&raw, &done, &started) == nil {
			m := jsonx.Decode(raw)
			m["submittedCount"], m["startedCount"] = done, started
			out = append(out, m)
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"exams": out})
}

// PUT /api/exams/{id}
func examPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !examManager(me) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	if id == "" || len(id) > 64 || id == "questions" {
		httpx.Error(w, http.StatusBadRequest, "شناسه نادرست است.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	title := strings.TrimSpace(clean(jsonx.Str(body, "title"), 120))
	if title == "" {
		httpx.Error(w, http.StatusBadRequest, "عنوان آزمون را بنویسید.")
		return
	}
	count := jsonx.Int(body, "count")
	if count < 0 || count > 200 {
		count = 0
	}
	status := "OPEN"
	if jsonx.Str(body, "status") == "CLOSED" {
		status = "CLOSED"
	}
	grades := []any{}
	for _, g := range jsonx.Arr(body, "grades") {
		m, _ := g.(map[string]any)
		label := strings.TrimSpace(clean(jsonx.Str(m, "label"), 40))
		if label == "" {
			continue
		}
		grades = append(grades, map[string]any{"min": math.Max(0, math.Min(100, examNum(m["min"]))), "code": clean(jsonx.Str(m, "code"), 6), "label": label})
	}
	var prev []byte
	existed := store.Pool.QueryRow(r.Context(), `SELECT data FROM exams WHERE id = $1`, id).Scan(&prev) == nil
	doc := jsonx.M{"id": id, "title": title, "intro": clean(jsonx.Str(body, "intro"), 600), "count": count, "pool": jsonx.Strings(body, "pool"), "targetIds": jsonx.Strings(body, "targetIds"), "status": status, "grades": grades}
	if existed {
		old := jsonx.Decode(prev)
		doc["createdAt"], doc["createdById"], doc["createdByName"] = old["createdAt"], old["createdById"], old["createdByName"]
	} else {
		doc["createdAt"], doc["createdById"], doc["createdByName"] = nowISO(), me.ID(), me.Name()
	}
	if _, err := store.Pool.Exec(r.Context(), `INSERT INTO exams (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = $2::jsonb`, id, jsonx.Encode(doc)); err != nil {
		internalError(w)
		return
	}
	if !existed && status == "OPEN" {
		ids := jsonx.Strings(doc, "targetIds")
		if len(ids) == 0 {
			ids = examAllStaffIDs(r, me.ID())
		}
		notify.Notify(r.Context(), ids, notify.Note{Kind: "alert", Label: "آزمون", Title: "آزمون جدید: " + title, Body: "پیش از ادامهٔ کار باید این آزمون را پاسخ دهید."}, me.ID())
	}
	httpx.OK(w)
}

func examAllStaffIDs(r *http.Request, except string) []string {
	rows, err := store.Pool.Query(r.Context(), `SELECT id FROM users WHERE COALESCE(data->>'isActive', 'true') <> 'false' AND data->>'role' <> 'SUPER_ADMIN' AND COALESCE(data->>'canSignOfficialLetters', 'false') <> 'true' AND id <> $1`, except)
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

// DELETE /api/exams/{id}: the exam and every answer given to it
func examDelete(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM exam_attempts WHERE exam_id = $1`, id)
	if _, err := store.Pool.Exec(r.Context(), `DELETE FROM exams WHERE id = $1`, id); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

// ---------- taking an exam ----------

func examGenderOf(r *http.Request, uid string) string {
	var g string
	_ = store.Pool.QueryRow(r.Context(), `SELECT COALESCE(data->>'gender', '') FROM users WHERE id = $1`, uid).Scan(&g)
	return g
}

func examForMe(r *http.Request, me auth.User) (jsonx.M, bool) {
	rows, err := store.Pool.Query(r.Context(), `SELECT e.data FROM exams e WHERE e.data->>'status' = 'OPEN' AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.user_id = $1 AND a.submitted) ORDER BY e.created_at`, me.ID())
	if err != nil {
		return nil, false
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		if rows.Scan(&raw) != nil {
			continue
		}
		e := jsonx.Decode(raw)
		ids := jsonx.Strings(e, "targetIds")
		if len(ids) > 0 {
			if !jsonx.Contains(ids, me.ID()) {
				continue
			}
		} else if examManager(me) { // an exam for «everybody» does not stop the managers themselves
			continue
		}
		return e, true
	}
	return nil, false
}

// the questions as one person will see them (never with the right answers)
func examPublicQuestions(qs []any) []any {
	out := []any{}
	for _, q := range qs {
		m, _ := q.(map[string]any)
		opts := []any{}
		for _, o := range jsonx.Arr(m, "options") {
			om, _ := o.(map[string]any)
			opts = append(opts, map[string]any{"text": jsonx.Str(om, "text")})
		}
		out = append(out, map[string]any{"id": jsonx.Str(m, "id"), "text": jsonx.Str(m, "text"), "type": jsonx.Str(m, "type"), "options": opts, "optional": jsonx.Bool(m, "optional"), "sensitive": jsonx.Bool(m, "sensitive")})
	}
	return out
}

// GET /api/exams/pending: the exam this person must answer now (none = nothing to do)
func examPending(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	e, ok := examForMe(r, me)
	if !ok {
		httpx.JSON(w, http.StatusOK, map[string]any{"exam": nil})
		return
	}
	id := jsonx.Str(e, "id")
	var raw []byte
	var att jsonx.M
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM exam_attempts WHERE exam_id = $1 AND user_id = $2`, id, me.ID()).Scan(&raw) == nil {
		att = jsonx.Decode(raw)
	} else {
		gender := examGenderOf(r, me.ID())
		bank, _ := store.RawList(r.Context(), `SELECT data FROM exam_questions ORDER BY created_at`)
		pool := map[string]bool{}
		for _, p := range jsonx.Strings(e, "pool") {
			pool[p] = true
		}
		cands := []jsonx.M{}
		for _, b := range bank {
			q := jsonx.Decode(b)
			if len(pool) > 0 && !pool[jsonx.Str(q, "id")] {
				continue
			}
			aud := jsonx.Str(q, "audience")
			if aud == "F" && gender != "F" || aud == "M" && gender != "M" {
				continue
			}
			cands = append(cands, q)
		}
		rand.Shuffle(len(cands), func(i, j int) { cands[i], cands[j] = cands[j], cands[i] })
		if n := jsonx.Int(e, "count"); n > 0 && n < len(cands) {
			cands = cands[:n]
		}
		if len(cands) == 0 { // nothing to ask this person: he is not held back
			httpx.JSON(w, http.StatusOK, map[string]any{"exam": nil})
			return
		}
		snap := []any{}
		for _, q := range cands {
			snap = append(snap, q)
		}
		att = jsonx.M{"examId": id, "userId": me.ID(), "userName": me.Name(), "gender": gender, "questions": snap, "startedAt": nowISO()}
		if _, err := store.Pool.Exec(r.Context(), `INSERT INTO exam_attempts (exam_id, user_id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (exam_id, user_id) DO NOTHING`, id, me.ID(), jsonx.Encode(att)); err != nil {
			internalError(w)
			return
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"exam": map[string]any{"id": id, "title": jsonx.Str(e, "title"), "intro": jsonx.Str(e, "intro")}, "questions": examPublicQuestions(jsonx.Arr(att, "questions"))})
}

// examScore adds up the points of an attempt: what can be checked by itself, plus the written answers the manager has marked
func examScore(att jsonx.M, exam jsonx.M) {
	answers := jsonx.Sub(att, "answers")
	manual := jsonx.Sub(att, "manual")
	earned, max, pending := 0.0, 0.0, 0
	for _, q := range jsonx.Arr(att, "questions") {
		m, _ := q.(map[string]any)
		id := jsonx.Str(m, "id")
		pts := examNum(m["points"])
		switch jsonx.Str(m, "type") {
		case "SINGLE", "MULTI":
			correct := map[int]bool{}
			for i, o := range jsonx.Arr(m, "options") {
				if om, ok := o.(map[string]any); ok && jsonx.Bool(om, "correct") {
					correct[i] = true
				}
			}
			if len(correct) == 0 {
				continue
			}
			max += pts
			got := map[int]bool{}
			switch v := answers[id].(type) {
			case json.Number, float64, int, int64:
				got[int(examNum(v))] = true
			case []any:
				for _, x := range v {
					got[int(examNum(x))] = true
				}
			}
			same := len(got) == len(correct)
			for k := range got {
				if !correct[k] {
					same = false
				}
			}
			if same {
				earned += pts
			}
		case "TEXT":
			if pts <= 0 {
				continue
			}
			if txt, _ := answers[id].(string); strings.TrimSpace(txt) == "" {
				continue
			}
			if v, ok := manual[id]; ok {
				max += pts
				earned += math.Max(0, math.Min(pts, examNum(v)))
			} else {
				pending++
			}
		}
	}
	att["earned"], att["max"], att["pending"] = earned, max, pending
	if max > 0 {
		pct := math.Round(earned/max*1000) / 10
		att["percent"] = pct
		att["grade"], att["gradeLabel"] = examGradeOf(exam, pct)
	} else {
		delete(att, "percent")
		delete(att, "grade")
		delete(att, "gradeLabel")
	}
}

func examLoad(r *http.Request, id string) (jsonx.M, bool) {
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM exams WHERE id = $1`, id).Scan(&raw) != nil {
		return nil, false
	}
	return jsonx.Decode(raw), true
}

// POST /api/exams/{id}/submit {answers:{questionId: value}}
func examSubmit(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	id := r.PathValue("id")
	exam, ok := examLoad(r, id)
	if !ok || jsonx.Str(exam, "status") != "OPEN" {
		httpx.Error(w, http.StatusNotFound, "این آزمون دیگر باز نیست.")
		return
	}
	body, ok2 := httpx.ReadBody(w, r)
	if !ok2 {
		return
	}
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM exam_attempts WHERE exam_id = $1 AND user_id = $2`, id, me.ID()).Scan(&raw) != nil {
		httpx.Error(w, http.StatusConflict, "آزمون برای شما شروع نشده است؛ صفحه را دوباره باز کنید.")
		return
	}
	att := jsonx.Decode(raw)
	if jsonx.Bool(att, "submitted") {
		httpx.OK(w)
		return
	}
	given := jsonx.Sub(body, "answers")
	clean1 := jsonx.M{}
	for _, q := range jsonx.Arr(att, "questions") {
		m, _ := q.(map[string]any)
		qid, typ, opt := jsonx.Str(m, "id"), jsonx.Str(m, "type"), jsonx.Bool(m, "optional")
		nopts := len(jsonx.Arr(m, "options"))
		v := given[qid]
		bad := func() { httpx.Error(w, http.StatusBadRequest, "به همهٔ سؤال‌های اجباری پاسخ بدهید (سؤال‌های «اختیاری» را می‌شود خالی گذاشت).") }
		switch typ {
		case "SINGLE":
			f, isNum := examNum(v), examIsNum(v)
			if !isNum || int(f) < 0 || int(f) >= nopts {
				if opt {
					continue
				}
				bad()
				return
			}
			clean1[qid] = f
		case "MULTI":
			arr, _ := v.([]any)
			sel := []any{}
			for _, x := range arr {
				if i := int(examNum(x)); i >= 0 && i < nopts {
					sel = append(sel, float64(i))
				}
			}
			if len(sel) == 0 {
				if opt {
					continue
				}
				bad()
				return
			}
			clean1[qid] = sel
		case "SCALE":
			f, isNum := examNum(v), examIsNum(v)
			if !isNum || f < 1 || f > 5 {
				if opt {
					continue
				}
				bad()
				return
			}
			clean1[qid] = f
		default:
			t, _ := v.(string)
			t = strings.TrimSpace(clean(t, 2000))
			if t == "" {
				if opt {
					continue
				}
				bad()
				return
			}
			clean1[qid] = t
		}
	}
	att["answers"], att["submitted"], att["submittedAt"] = clean1, true, nowISO()
	examScore(att, exam)
	if _, err := store.Pool.Exec(r.Context(), `UPDATE exam_attempts SET data = $3::jsonb, submitted = true WHERE exam_id = $1 AND user_id = $2`, id, me.ID(), jsonx.Encode(att)); err != nil {
		internalError(w)
		return
	}
	httpx.OK(w)
}

// ---------- what only the manager sees ----------

// GET /api/exams/{id}/results
func examResults(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	exam, ok := examLoad(r, id)
	if !ok {
		httpx.Error(w, http.StatusNotFound, "آزمون پیدا نشد.")
		return
	}
	rows, err := store.Pool.Query(r.Context(), `SELECT data FROM exam_attempts WHERE exam_id = $1 ORDER BY submitted DESC, created_at`, id)
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	out := []jsonx.M{}
	for rows.Next() {
		var raw []byte
		if rows.Scan(&raw) == nil {
			out = append(out, jsonx.Decode(raw))
		}
	}
	// who has not even started
	targets := jsonx.Strings(exam, "targetIds")
	if len(targets) == 0 {
		targets = examAllStaffIDs(r, "")
	}
	seen := map[string]bool{}
	for _, a := range out {
		seen[jsonx.Str(a, "userId")] = true
	}
	waiting := []map[string]any{}
	for _, uid := range targets {
		if seen[uid] {
			continue
		}
		var name string
		if store.Pool.QueryRow(r.Context(), `SELECT COALESCE(data->>'fullName', '') FROM users WHERE id = $1`, uid).Scan(&name) == nil && name != "" {
			waiting = append(waiting, map[string]any{"userId": uid, "userName": name})
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"exam": exam, "attempts": out, "waiting": waiting})
}

// POST /api/exams/{id}/grade {userId, manual:{questionId: points}}: the manager marks the written answers
func examGrade(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Forbidden(w)
		return
	}
	id := r.PathValue("id")
	exam, ok := examLoad(r, id)
	if !ok {
		httpx.Error(w, http.StatusNotFound, "آزمون پیدا نشد.")
		return
	}
	body, ok2 := httpx.ReadBody(w, r)
	if !ok2 {
		return
	}
	uid := jsonx.Str(body, "userId")
	var raw []byte
	if store.Pool.QueryRow(r.Context(), `SELECT data FROM exam_attempts WHERE exam_id = $1 AND user_id = $2 AND submitted`, id, uid).Scan(&raw) != nil {
		httpx.Error(w, http.StatusNotFound, "پاسخی پیدا نشد.")
		return
	}
	att := jsonx.Decode(raw)
	manual := jsonx.Sub(att, "manual")
	if manual == nil {
		manual = jsonx.M{}
	}
	for k, v := range jsonx.Sub(body, "manual") {
		if v == nil {
			delete(manual, k)
			continue
		}
		manual[k] = examNum(v)
	}
	att["manual"] = manual
	if n := clean(jsonx.Str(body, "managerNote"), 1000); n != "" || body["managerNote"] != nil {
		att["managerNote"] = n
	}
	examScore(att, exam)
	if _, err := store.Pool.Exec(r.Context(), `UPDATE exam_attempts SET data = $3::jsonb WHERE exam_id = $1 AND user_id = $2`, id, uid, jsonx.Encode(att)); err != nil {
		internalError(w)
		return
	}
	httpx.JSON(w, http.StatusOK, att)
}

func registerExams(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/exams/ai-questions", auth.Require(examAiQuestions))
	mux.HandleFunc("POST /api/recruit/ai-job", auth.Require(recruitAiJob))
	mux.HandleFunc("GET /api/exams/pending", auth.Require(examPending))
	mux.HandleFunc("GET /api/exams/questions", auth.Require(examQuestionList))
	mux.HandleFunc("PUT /api/exams/questions/{id}", auth.Require(examQuestionPut))
	mux.HandleFunc("DELETE /api/exams/questions/{id}", auth.Require(examQuestionDelete))
	mux.HandleFunc("GET /api/exams", auth.Require(examList))
	mux.HandleFunc("PUT /api/exams/{id}", auth.Require(examPut))
	mux.HandleFunc("DELETE /api/exams/{id}", auth.Require(examDelete))
	mux.HandleFunc("POST /api/exams/{id}/submit", auth.Require(examSubmit))
	mux.HandleFunc("GET /api/exams/{id}/results", auth.Require(examResults))
	mux.HandleFunc("POST /api/exams/{id}/grade", auth.Require(examGrade))
}
