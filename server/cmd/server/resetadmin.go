package main

import (
	"context"
	"crypto/rand"
	"fmt"
	"math/big"
	"os"
	"strings"

	"automation/server/internal/auth"
	"automation/server/internal/config"
	"automation/server/internal/store"
)

// resetAdmin: `/server reset-admin [user name or e-mail]` - for the day the only administrator forgot the password.
// It is run on the server itself (docker compose exec app /server reset-admin), so whoever can do that is trusted already.
// It sets a new random password, switches the two-step sign-in off for that person and ends all of their sign-ins.
func resetAdmin(cfg config.Config, who string) int {
	ctx := context.Background()
	if err := store.Init(ctx, cfg); err != nil {
		fmt.Fprintln(os.Stderr, "database:", err)
		return 1
	}
	rows, err := store.Pool.Query(ctx, `SELECT id, email, COALESCE(data->>'fullName','') FROM users WHERE data->>'role' = 'SUPER_ADMIN' ORDER BY id`)
	if err != nil {
		fmt.Fprintln(os.Stderr, "database:", err)
		return 1
	}
	type adm struct{ id, email, name string }
	var all []adm
	for rows.Next() {
		var a adm
		if rows.Scan(&a.id, &a.email, &a.name) == nil {
			all = append(all, a)
		}
	}
	rows.Close()
	if len(all) == 0 {
		fmt.Fprintln(os.Stderr, "No administrator found.")
		return 1
	}
	var pick *adm
	who = strings.ToLower(strings.TrimSpace(who))
	for i := range all {
		if who != "" && (strings.ToLower(all[i].email) == who || all[i].id == who) {
			pick = &all[i]
		}
	}
	if pick == nil && who == "" && len(all) == 1 {
		pick = &all[0]
	}
	if pick == nil {
		fmt.Println("Administrators (give one of the user names):")
		for _, a := range all {
			fmt.Printf("  %s   %s\n", a.email, a.name)
		}
		fmt.Println("Example: docker compose exec app /server reset-admin <user name>")
		return 2
	}
	const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	pw := make([]byte, 16)
	for i := range pw {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(letters))))
		if err != nil {
			fmt.Fprintln(os.Stderr, "random:", err)
			return 1
		}
		pw[i] = letters[n.Int64()]
	}
	hash, err := auth.HashPassword(string(pw))
	if err != nil {
		fmt.Fprintln(os.Stderr, "hash:", err)
		return 1
	}
	if _, err := store.Pool.Exec(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, pick.id, hash); err != nil {
		fmt.Fprintln(os.Stderr, "database:", err)
		return 1
	}
	_, _ = store.Pool.Exec(ctx, `DELETE FROM user_2fa WHERE user_id = $1`, pick.id)
	auth.EndSessions(ctx, pick.id, "")
	fmt.Printf("\nNew password for %s (%s):\n\n    %s\n\n", pick.email, pick.name, pw)
	fmt.Println("Sign in with it, then change it at once from the profile. Two-step sign-in was switched off for this person and every old sign-in ended.")
	fmt.Println("If the sign-in page says the account is locked, wait 10 minutes or restart the app: docker compose restart app")
	return 0
}
