package api

import (
	"compress/gzip"
	"strings"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/store"
)

// hideSignatures keeps the sample signatures of the staff out of what every employee receives: only administrators and the
// person themself get the image; everybody else just learns that one exists (hasSignature).
func hideSignatures(me auth.User, staff []jsonx.M) {
	if me.IsAdmin() {
		return
	}
	for _, u := range staff {
		if jsonx.Str(u, "signatureUrl") == "" {
			continue
		}
		if jsonx.Str(u, "id") != me.ID() {
			delete(u, "signatureUrl")
			u["hasSignature"] = true
		}
	}
}

// state returns everything the signed-in user may see in one request. Regular users only get their own
// transfers, tasks and reports; admins get all of them.
func state(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := auth.Current(r)
	admin := me.IsAdmin()
	id := me.ID()

	fail := func(err error) bool {
		if err != nil {
			httpx.Error(w, http.StatusInternalServerError, "internal error")
			return true
		}
		return false
	}

	urows, err := store.Pool.Query(ctx, `SELECT id, email, data FROM users ORDER BY created_at`)
	if fail(err) {
		return
	}
	staff := []jsonx.M{}
	for urows.Next() {
		var uid, email string
		var data []byte
		if err := urows.Scan(&uid, &email, &data); fail(err) {
			urows.Close()
			return
		}
		staff = append(staff, auth.FromRow(uid, email, data))
	}
	urows.Close()
	hideSignatures(me, staff)
	if me.Isolated() { // a representative or his employee sees himself, the people named for him and the managing director only
		staff = agentVisibleStaff(me, staff)
	}

	departments, err := store.RawList(ctx, `SELECT data FROM departments`)
	if fail(err) {
		return
	}

	var transfers, auditLogs, tasks, reports = empty(), empty(), empty(), empty()
	if admin {
		// Admins see everything, except what they themselves removed from their own list.
		transfers, err = store.RawList(ctx,
			`SELECT data FROM transfers t
			 WHERE NOT EXISTS (SELECT 1 FROM transfer_hidden h WHERE h.transfer_id = t.id AND h.user_id = $1)
			 ORDER BY t.created_at DESC`, id)
	} else {
		transfers, err = store.RawList(ctx,
			`SELECT data FROM transfers t
			 WHERE (t.sender_id = $1 OR $1 = ANY(t.recipient_ids))
			   AND NOT EXISTS (SELECT 1 FROM transfer_hidden h WHERE h.transfer_id = t.id AND h.user_id = $1)
			 ORDER BY t.created_at DESC`, id)
	}
	if fail(err) {
		return
	}
	if admin {
		if auditLogs, err = store.RawList(ctx, `SELECT data FROM audit_logs ORDER BY created_at DESC LIMIT 2000`); fail(err) {
			return
		}
	}
	if me.CanUseTasks() {
		if admin {
			if me.Role() == "SUPER_ADMIN" {
				tasks, err = store.RawList(ctx, `SELECT data FROM tasks ORDER BY created_at DESC`)
			} else { // the archive is seen by the top admin and by the people who had a part in the task only
				tasks, err = store.RawList(ctx, `SELECT data FROM tasks WHERE COALESCE(data->>'archived', '') <> 'true' OR creator_id = $1 OR $1 = ANY(assignee_ids) OR data->>'approverId' = $1 OR data->'watcherIds' ? $1 ORDER BY created_at DESC`, id)
			}
			if !fail(err) {
				reports, err = store.RawList(ctx, `SELECT data FROM daily_reports ORDER BY report_date DESC LIMIT 1500`)
			}
		} else {
			mgd := managedStaff(ctx, id)
			tasks, err = store.RawList(ctx, `SELECT data FROM tasks WHERE creator_id = $1 OR $1 = ANY(assignee_ids) OR data->>'approverId' = $1 OR data->'watcherIds' ? $1 OR creator_id = ANY($2::text[]) OR assignee_ids && $2::text[] ORDER BY created_at DESC`, id, mgd)
			if !fail(err) {
				reports, err = store.RawList(ctx,
					`SELECT data FROM daily_reports WHERE user_id = $1 OR $1 = ANY(recipient_ids) OR user_id = ANY($2::text[]) ORDER BY report_date DESC LIMIT 600`, id, mgd)
			}
		}
		if fail(err) {
			return
		}
	}

	customers, deals, activities := empty(), empty(), empty()
	if me.CanUseCrm() {
		if crmSeesAll(me) {
			if customers, err = store.RawList(ctx, `SELECT data FROM crm_customers ORDER BY (data->>'name')`); fail(err) {
				return
			}
			if deals, err = store.RawList(ctx, `SELECT data FROM crm_deals WHERE `+notStandalone+` ORDER BY id`); fail(err) {
				return
			}
			if activities, err = store.RawList(ctx, `SELECT data FROM crm_activities ORDER BY created_at DESC LIMIT 2000`); fail(err) {
				return
			}
		} else {
			// a salesperson gets only their own customers, the opportunities they work on and the history of those customers
			// (a unit manager also gets those of the people of the unit)
			managed := crmPeople(ctx, me)
			if customers, err = store.RawList(ctx, `SELECT data FROM crm_customers WHERE id IN `+crmMyCustomerIDs+` ORDER BY (data->>'name')`, id, managed); fail(err) {
				return
			}
			// customers an administrator showed to this representative («agentViewerIds»): only their name and details without any number or address
			if me.Isolated() {
				shared, serr := store.RawList(ctx, `SELECT data FROM crm_customers WHERE data->'agentViewerIds' @> to_jsonb($1::text) AND id NOT IN `+crmMyCustomerIDs+` ORDER BY (data->>'name')`, id, managed)
				if fail(serr) {
					return
				}
				for _, raw := range shared {
					customers = append(customers, json.RawMessage(jsonx.Encode(redactContacts(jsonx.Decode(raw)))))
				}
			}
			if deals, err = store.RawList(ctx, `SELECT data FROM crm_deals WHERE `+notStandalone+` AND `+crmMyDeals+` ORDER BY id`, id, managed); fail(err) {
				return
			}
			if activities, err = store.RawList(ctx, `SELECT data FROM crm_activities WHERE customer_id IN `+crmMyCustomerIDs+` OR owner_id = $1 OR owner_id = ANY($2::text[]) ORDER BY created_at DESC LIMIT 2000`, id, managed); fail(err) {
				return
			}
		}
	}

	var settings any
	var raw []byte
	if err := store.Pool.QueryRow(ctx, `SELECT data FROM settings WHERE key = 'main'`).Scan(&raw); err == nil {
		settings = jsonRaw(raw)
	}

	jsonTagged(w, r, map[string]any{
		"me":          me.M,
		"tasks":       tasks,
		"reports":     reports,
		"customers":   customers,
		"deals":       deals,
		"activities":  activities,
		"staff":       staff,
		"departments": departments,
		"transfers":   transfers,
		"auditLogs":   auditLogs,
		"settings":    settings,
	})
}

// jsonTagged answers with the JSON of v and a tag of its content. The app asks for the big lists again and again; when nothing changed since the last
// answer the tag is the same and only «304» is sent (no body), so a slow line does not carry megabytes over and over.
// The tag is kept by the app in memory (the answer itself is never cached by the browser).
func jsonTagged(w http.ResponseWriter, r *http.Request, v any, minuteKeys ...string) {
	body, err := json.Marshal(v)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, "internal error")
		return
	}
	// The app asks for the whole state every few seconds; when nothing changed since the last answer the tag is the same and only «304» is sent (no body),
	// a time that moves on all the time (the last moment the program was seen) must not make every answer «new»: in the tag it counts to the minute only
	hashed := body
	if m, ok := v.(map[string]any); ok && len(minuteKeys) > 0 {
		c := make(map[string]any, len(m))
		for k, x := range m {
			c[k] = x
		}
		for _, k := range minuteKeys {
			if t, ok := c[k].(string); ok && len(t) > 16 {
				c[k] = t[:16]
			}
		}
		if hb, err := json.Marshal(c); err == nil {
			hashed = hb
		}
	}
	sum := sha256.Sum256(hashed)
	tag := `"` + hex.EncodeToString(sum[:12]) + `"`
	w.Header().Set("ETag", tag)
	if r.Header.Get("If-None-Match") == tag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Add("Vary", "Accept-Encoding")
	// the whole state is several megabytes of JSON: squeezed (about a tenth) it reaches a slow line far sooner
	if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") && w.Header().Get("Content-Encoding") == "" {
		w.Header().Set("Content-Encoding", "gzip")
		w.WriteHeader(http.StatusOK)
		gz, _ := gzip.NewWriterLevel(w, gzip.BestSpeed)
		_, _ = gz.Write(append(body, 0x0a))
		_ = gz.Close()
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(append(body, 0x0a))
}

// statsData hands the whole company's numbers to people allowed to see the management statistics
// (admins, or users given that permission), whatever their own transfers/tasks view is.
func statsData(w http.ResponseWriter, r *http.Request) {
	if !auth.Current(r).CanViewStats() {
		httpx.Forbidden(w)
		return
	}
	ctx := r.Context()
	fail := func(err error) bool {
		if err != nil {
			httpx.Error(w, http.StatusInternalServerError, "internal error")
			return true
		}
		return false
	}
	urows, err := store.Pool.Query(ctx, `SELECT id, email, data FROM users ORDER BY created_at`)
	if fail(err) {
		return
	}
	staff := []jsonx.M{}
	for urows.Next() {
		var uid, email string
		var data []byte
		if err := urows.Scan(&uid, &email, &data); fail(err) {
			urows.Close()
			return
		}
		staff = append(staff, auth.FromRow(uid, email, data))
	}
	urows.Close()
	hideSignatures(auth.Current(r), staff)
	out := map[string]any{"staff": staff}
	for key, q := range map[string]string{
		// the reports count and list letters but never show their text or pictures: the bodies, the scanned signatures and stamps and the people's pictures are left out (they are the heaviest part)
		"transfers": `SELECT (data - 'letterContentHtml' - 'fileDataUrl' - 'signatureImageUrl' - 'companyStampImageUrl' - 'sender' - 'recipients')
			|| jsonb_build_object('sender', COALESCE(data->'sender', '{}'::jsonb) - 'signatureUrl' - 'avatarUrl',
				'recipients', COALESCE((SELECT jsonb_agg(r - 'signatureUrl' - 'avatarUrl') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data->'recipients') = 'array' THEN data->'recipients' ELSE '[]'::jsonb END) r), '[]'::jsonb))
			FROM transfers ORDER BY created_at DESC`,
		"tasks":     `SELECT data FROM tasks ORDER BY created_at DESC`,
		"reports":   `SELECT data FROM daily_reports ORDER BY report_date DESC LIMIT 1500`,
		"customers": `SELECT data FROM crm_customers`,
		"deals":     `SELECT data FROM crm_deals WHERE `+notStandalone,
		"warranties": `SELECT data FROM warranties ORDER BY created_at DESC LIMIT 5000`,
		"warrantyClaims": `SELECT data FROM warranty_claims ORDER BY created_at DESC LIMIT 5000`,
		"supportSubs": `SELECT data FROM support_subs ORDER BY created_at DESC LIMIT 5000`,
		"supportTickets": `SELECT data FROM support_tickets ORDER BY created_at DESC LIMIT 5000`,
		"missing":   `SELECT data FROM crm_activities WHERE data->>'type' = 'MISSING' ORDER BY created_at DESC LIMIT 5000`,
		// what each salesperson did (calls, meetings, notes, quotes, follow-ups) for the sales analysis; the texts are left out to keep it light
		"activities": `SELECT data - 'text' FROM crm_activities WHERE data->>'type' <> 'MISSING' AND created_at > now() - interval '400 days' ORDER BY created_at DESC LIMIT 30000`,
	} {
		var rows []json.RawMessage
		var err error
		if key == "tasks" && auth.Current(r).Role() != "SUPER_ADMIN" { // archived tasks: top admin and the people involved only
			rows, err = store.RawList(ctx, `SELECT data FROM tasks WHERE COALESCE(data->>'archived', '') <> 'true' OR creator_id = $1 OR $1 = ANY(assignee_ids) ORDER BY created_at DESC`, auth.Current(r).ID())
		} else {
			rows, err = store.RawList(ctx, q)
		}
		if fail(err) {
			return
		}
		out[key] = rows
	}
	jsonTagged(w, r, out)
}
