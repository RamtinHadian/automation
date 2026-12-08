package api

import (
	"net/http"
	"sort"
	"strings"
	"time"

	"automation/server/internal/auth"
	"automation/server/internal/httpx"
	"automation/server/internal/jsonx"
	"automation/server/internal/notify"
	"automation/server/internal/store"
)

// Chat groups, like Telegram: only the manager (CEO / super admin) creates a group and chooses its members.
// A group is visible ONLY to its members; everyone else never sees it in any list (the server never returns it to them).

type chatGroup struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	MemberIDs []string `json:"memberIds"`
	LastText  string   `json:"lastText"`
	LastAt    string   `json:"lastAt"`
	LastFrom  string   `json:"lastFrom"`
	Unread    int      `json:"unread"`
	CanManage bool     `json:"canManage"`
	CreatedAt string   `json:"createdAt"`
}

type groupMsg struct {
	ID   string `json:"id"`
	From string `json:"from"`
	Text string `json:"text"`
	At   string `json:"at"`
	Seen int    `json:"seen"` // how many other members have opened the group since this message
}

func isGroupMember(r *http.Request, gid, uid string) bool {
	var ok bool
	_ = store.Pool.QueryRow(r.Context(), `SELECT $2 = ANY(member_ids) FROM chat_groups WHERE id = $1`, gid, uid).Scan(&ok)
	return ok
}

// chatGroupList: the groups I belong to (and only those), with the last message and my unread count.
func chatGroupList(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	rows, err := store.Pool.Query(r.Context(), `
		SELECT g.id, g.name, g.member_ids, g.created_at,
		  COALESCE(lm.text, ''), COALESCE(lm.created_at, g.created_at), COALESCE(lm.sender_id, ''),
		  (SELECT count(*) FROM chat_group_messages m WHERE m.group_id = g.id AND m.sender_id <> $1
		     AND m.created_at > COALESCE((SELECT last_read_at FROM chat_group_reads x WHERE x.group_id = g.id AND x.user_id = $1), 'epoch'))
		FROM chat_groups g
		LEFT JOIN LATERAL (SELECT text, created_at, sender_id FROM chat_group_messages WHERE group_id = g.id ORDER BY created_at DESC LIMIT 1) lm ON true
		WHERE $1 = ANY(g.member_ids)`, me.ID())
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	list := []chatGroup{}
	manager := examManager(me)
	for rows.Next() {
		var g chatGroup
		var created, last time.Time
		if rows.Scan(&g.ID, &g.Name, &g.MemberIDs, &created, &g.LastText, &last, &g.LastFrom, &g.Unread) == nil {
			g.CreatedAt, g.LastAt, g.CanManage = iso(created), iso(last), manager
			list = append(list, g)
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].LastAt > list[j].LastAt })
	httpx.JSON(w, http.StatusOK, map[string]any{"groups": list})
}

// chatGroupManage: for the manager only, every group (to edit members), whether or not the manager is inside it.
func chatGroupManage(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Error(w, http.StatusForbidden, "forbidden")
		return
	}
	rows, err := store.Pool.Query(r.Context(), `SELECT id, name, member_ids, created_at FROM chat_groups ORDER BY created_at DESC`)
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	list := []chatGroup{}
	for rows.Next() {
		var g chatGroup
		var created time.Time
		if rows.Scan(&g.ID, &g.Name, &g.MemberIDs, &created) == nil {
			g.CreatedAt, g.CanManage = iso(created), true
			list = append(list, g)
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"groups": list})
}

func chatGroupPut(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	if !examManager(me) {
		httpx.Error(w, http.StatusForbidden, "فقط مدیر می‌تواند گروه بسازد یا اعضا را تغییر دهد.")
		return
	}
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	name := strings.TrimSpace(jsonx.Str(body, "name"))
	if id == "" || name == "" || len([]rune(name)) > 80 {
		httpx.Error(w, http.StatusBadRequest, "نام گروه را بنویسید (حداکثر ۸۰ نویسه).")
		return
	}
	seen := map[string]bool{}
	members := []string{}
	for _, m := range jsonx.Strings(body, "memberIds") {
		if m != "" && !seen[m] {
			seen[m] = true
			members = append(members, m)
		}
	}
	if len(members) < 1 {
		httpx.Error(w, http.StatusBadRequest, "حداقل یک عضو انتخاب کنید.")
		return
	}
	var old []string
	_ = store.Pool.QueryRow(r.Context(), `SELECT member_ids FROM chat_groups WHERE id = $1`, id).Scan(&old)
	if _, err := store.Pool.Exec(r.Context(), `
		INSERT INTO chat_groups (id, name, member_ids, created_by) VALUES ($1, $2, $3, $4)
		ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, member_ids = EXCLUDED.member_ids`, id, name, members, me.ID()); err != nil {
		internalError(w)
		return
	}
	was := map[string]bool{}
	for _, o := range old {
		was[o] = true
	}
	for _, m := range members { // a newcomer starts with nothing unread
		if !was[m] {
			_, _ = store.Pool.Exec(r.Context(), `INSERT INTO chat_group_reads (group_id, user_id, last_read_at) VALUES ($1, $2, now())
				ON CONFLICT (group_id, user_id) DO UPDATE SET last_read_at = now()`, id, m)
		}
	}
	httpx.OK(w)
}

func chatGroupDelete(w http.ResponseWriter, r *http.Request) {
	if !examManager(auth.Current(r)) {
		httpx.Error(w, http.StatusForbidden, "forbidden")
		return
	}
	id := r.PathValue("id")
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM chat_group_messages WHERE group_id = $1`, id)
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM chat_group_reads WHERE group_id = $1`, id)
	_, _ = store.Pool.Exec(r.Context(), `DELETE FROM chat_groups WHERE id = $1`, id)
	httpx.OK(w)
}

func chatGroupMessages(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r).ID()
	gid := r.PathValue("id")
	if !isGroupMember(r, gid, me) {
		httpx.Error(w, http.StatusNotFound, "not found") // a non-member learns nothing, not even that it exists
		return
	}
	rows, err := store.Pool.Query(r.Context(), `
		SELECT id, sender_id, text, created_at,
		  (SELECT count(*) FROM chat_group_reads x WHERE x.group_id = t.group_id AND x.user_id <> t.sender_id AND x.last_read_at >= t.created_at)
		FROM (SELECT * FROM chat_group_messages WHERE group_id = $1 ORDER BY created_at DESC LIMIT 300) t ORDER BY created_at ASC`, gid)
	if err != nil {
		internalError(w)
		return
	}
	defer rows.Close()
	out := []groupMsg{}
	for rows.Next() {
		var m groupMsg
		var at time.Time
		if rows.Scan(&m.ID, &m.From, &m.Text, &at, &m.Seen) == nil {
			m.At = iso(at)
			out = append(out, m)
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"messages": out})
}

func chatGroupSend(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r)
	gid := r.PathValue("id")
	body, ok := httpx.ReadBody(w, r)
	if !ok {
		return
	}
	text := strings.TrimSpace(jsonx.Str(body, "text"))
	if text == "" || len([]rune(text)) > 2000 {
		httpx.Error(w, http.StatusBadRequest, "پیام خالی یا خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).")
		return
	}
	var name string
	var members []string
	if err := store.Pool.QueryRow(r.Context(), `SELECT name, member_ids FROM chat_groups WHERE id = $1`, gid).Scan(&name, &members); err != nil {
		httpx.Error(w, http.StatusNotFound, "not found")
		return
	}
	inside := false
	for _, m := range members {
		if m == me.ID() {
			inside = true
		}
	}
	if !inside {
		httpx.Error(w, http.StatusNotFound, "not found")
		return
	}
	id := chatID()
	var at time.Time
	if err := store.Pool.QueryRow(r.Context(), `INSERT INTO chat_group_messages (id, group_id, sender_id, text) VALUES ($1, $2, $3, $4) RETURNING created_at`, id, gid, me.ID(), text).Scan(&at); err != nil {
		internalError(w)
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `INSERT INTO chat_group_reads (group_id, user_id, last_read_at) VALUES ($1, $2, now())
		ON CONFLICT (group_id, user_id) DO UPDATE SET last_read_at = now()`, gid, me.ID())
	preview := text
	if rs := []rune(preview); len(rs) > 140 {
		preview = string(rs[:140]) + "…"
	}
	notify.Notify(r.Context(), members, notify.Note{
		Kind: "chat", Label: "پیام گروه", Title: me.Name() + " در «" + name + "»", Body: preview,
		Ref: jsonx.M{"type": "chat", "id": "g:" + gid}, Repeat: true,
	}, me.ID())
	httpx.JSON(w, http.StatusOK, groupMsg{ID: id, From: me.ID(), Text: text, At: iso(at)})
}

func chatGroupRead(w http.ResponseWriter, r *http.Request) {
	me := auth.Current(r).ID()
	gid := r.PathValue("id")
	if !isGroupMember(r, gid, me) {
		httpx.Error(w, http.StatusNotFound, "not found")
		return
	}
	_, _ = store.Pool.Exec(r.Context(), `INSERT INTO chat_group_reads (group_id, user_id, last_read_at) VALUES ($1, $2, now())
		ON CONFLICT (group_id, user_id) DO UPDATE SET last_read_at = now()`, gid, me)
	_, _ = store.Pool.Exec(r.Context(),
		`UPDATE notifications SET data = jsonb_set(data, '{read}', 'true') WHERE user_id = $1 AND data->>'kind' = 'chat' AND data#>>'{ref,id}' = $2 AND data->>'read' = 'false'`, me, "g:"+gid)
	httpx.OK(w)
}

func registerChatGroups(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/chat/groups", auth.Require(chatGroupList))
	mux.HandleFunc("GET /api/chat/groups-manage", auth.Require(chatGroupManage))
	mux.HandleFunc("PUT /api/chat/groups/{id}", auth.Require(chatGroupPut))
	mux.HandleFunc("DELETE /api/chat/groups/{id}", auth.Require(chatGroupDelete))
	mux.HandleFunc("GET /api/chat/groups/{id}/messages", auth.Require(chatGroupMessages))
	mux.HandleFunc("POST /api/chat/groups/{id}/messages", auth.Require(chatGroupSend))
	mux.HandleFunc("POST /api/chat/groups/{id}/read", auth.Require(chatGroupRead))
}
