package api

import (
	"testing"
	"time"
)

func TestSmsCodeOnceAndTries(t *testing.T) {
	c := newSmsCode("t:1", time.Minute)
	if len(c) != 6 {
		t.Fatalf("code %q", c)
	}
	if checkSmsCode("t:1", "000000x") {
		t.Fatal("wrong code accepted")
	}
	if !checkSmsCode("t:1", c) {
		t.Fatal("right code refused")
	}
	if checkSmsCode("t:1", c) {
		t.Fatal("a code must work once")
	}
	c = newSmsCode("t:2", time.Minute)
	for i := 0; i < 5; i++ {
		checkSmsCode("t:2", "111111")
	}
	if checkSmsCode("t:2", c) {
		t.Fatal("code must die after 5 wrong tries")
	}
}

func TestUserMobile(t *testing.T) {
	if userMobile(map[string]any{"mobile": "+98 912 345 6789"}) != "09123456789" {
		t.Fatal("normalise")
	}
	if userMobile(map[string]any{"mobile": "03133920"}) != "" {
		t.Fatal("a landline is no mobile")
	}
}

func TestAdminPasswordRule(t *testing.T) {
	for _, bad := range []string{"Ab1", "abcdefgh1", "ABCDEFGH1", "Abcdefgh", "12345678"} {
		if adminPasswordRule(bad) == "" {
			t.Fatalf("%q should be refused", bad)
		}
	}
	if adminPasswordRule("Abcdefg1") != "" {
		t.Fatal("good password refused")
	}
}
