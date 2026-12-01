#!/usr/bin/env bash
# Pulls the deployment branch and rebuilds the stack only when there is something new.
# Runs every 30 seconds from a systemd service (it switches itself over from the old
# once-a-minute cron job the first time it runs as root); safe to run by hand.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BRANCH="${BRANCH:-frontend}"
# every installation folder gets its own service, lock and log (the first one keeps the old names)
BASE="$(basename "$DIR")"
if [ "$BASE" = "automation" ]; then SVC=automation-update; else SVC="automation-update-$BASE"; fi
UNIT=/etc/systemd/system/$SVC.service

# Install the 30-second loop once (needs root + systemd) and retire the cron job.
ensure_loop() {
  [ "$(id -u)" -eq 0 ] && [ -d /run/systemd/system ] || return 0
  local want
  want="$(cat <<UNITEOF
[Unit]
Description=Automation: pull the new version from GitHub every 30 seconds
After=network-online.target docker.service

[Service]
Environment=BRANCH=$BRANCH
ExecStart=/bin/bash -c 'while true; do flock -n /var/lock/$SVC.lock bash "$DIR/auto-update.sh" >> /var/log/$SVC.log 2>&1; sleep 30; done'
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
UNITEOF
)"
  # install the service, and repair it when an older version of this script wrote a different one
  if [ -f "$UNIT" ] && [ "$(cat "$UNIT")" = "$want" ]; then return 0; fi
  echo "$want" > "$UNIT"
  systemctl daemon-reload
  systemctl enable "$SVC.service" >/dev/null 2>&1 || return 0
  rm -f "/etc/cron.d/$SVC"; systemctl restart --no-block "$SVC.service"
  echo "$(date -Is) update service installed/repaired"
}

main() {
  cd "$DIR"
  ensure_loop
  git fetch -q origin "$BRANCH"
  local want built
  want="$(git rev-parse "origin/$BRANCH")"
  built="$(cat "$DIR/.built-commit" 2>/dev/null || true)"
  # compare with the last commit that was really built (a manual git pull must not make us skip the build)
  if [ "$want" = "$built" ]; then
    return 0
  fi
  echo "$(date -Is) updating to $(git rev-parse --short "origin/$BRANCH")"
  git checkout -q -B "$BRANCH" "origin/$BRANCH"   # (not `git pull`: it fails with "Cannot fast-forward to multiple branches" in clones that have several branches)
  # code left over from an older copy (files that no longer exist in the new version) breaks the build; only the two code folders are cleaned,
  # .env, the database, backups and uploaded files are never touched
  git clean -fdq -- server web 2>/dev/null || true
  docker compose up -d --build
  echo "$want" > "$DIR/.built-commit"
  docker image prune -f >/dev/null 2>&1 || true
  echo "$(date -Is) update finished"
  # optional: send the finished image to the public demo server, which has no internet of its own (see push-to-demo.sh; only when demo-push.env exists)
  if [ -f "$DIR/demo-push.env" ]; then timeout 1200 bash "$DIR/push-to-demo.sh" || echo "$(date -Is) the demo push did not finish (see above)"; fi
}

# The whole script is read before it runs: the git pull above may replace this very file.
main "$@"
exit $?
