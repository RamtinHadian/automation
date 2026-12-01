#!/usr/bin/env bash
# Optional. Runs on the OFFICE server (the one that can reach GitHub): after it has built a new version, it sends the finished app image to the PUBLIC DEMO
# server, which cannot reach GitHub / Docker Hub / npm itself. It is called by auto-update.sh when the file demo-push.env exists; safe to run by hand:
#   sudo bash push-to-demo.sh          (add  force  to send even when this version was already sent)
#
# demo-push.env (next to this script) says where the demo is, for example:
#   DEMO_HOST=hoormand@194.150.71.141
#   DEMO_PORT=2200
#   DEMO_KEY=/root/.ssh/demo_push
#   DEMO_DIR=/opt/demohoormandcrm
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$DIR/demo-push.env" ] || { echo "no demo-push.env: nothing to do"; exit 0; }
# shellcheck disable=SC1091
. "$DIR/demo-push.env"
: "${DEMO_HOST:?DEMO_HOST is missing in demo-push.env}"
DEMO_PORT="${DEMO_PORT:-22}"
DEMO_DIR="${DEMO_DIR:-/opt/demohoormandcrm}"
DEMO_KEY="${DEMO_KEY:-/root/.ssh/demo_push}"
SSH=(ssh -i "$DEMO_KEY" -p "$DEMO_PORT" -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
say() { echo "$(date -Is) push-to-demo: $*"; }

cd "$DIR"
built="$(cat "$DIR/.built-commit" 2>/dev/null || true)"
sent="$(cat "$DIR/.demo-pushed" 2>/dev/null || true)"
if [ "${1:-}" != "force" ] && [ -n "$built" ] && [ "$built" = "$sent" ]; then say "this version is already on the demo"; exit 0; fi

img="$(docker compose images -q app 2>/dev/null | head -1)"
[ -n "$img" ] || { say "could not find the built app image"; exit 1; }
docker tag "$img" demohoormandcrm-app:push || exit 1

"${SSH[@]}" "$DEMO_HOST" 'echo connected' >/dev/null 2>&1 || { say "the demo server does not accept the connection (key, host or port)"; exit 1; }

say "sending the image ($(docker image inspect demohoormandcrm-app:push --format '{{.Size}}') bytes before compression)"
if ! docker save demohoormandcrm-app:push | gzip -1 | "${SSH[@]}" "$DEMO_HOST" 'gunzip | docker load' ; then say "sending failed"; exit 1; fi

say "starting it on the demo"
"${SSH[@]}" "$DEMO_HOST" "cd '$DEMO_DIR' && docker tag demohoormandcrm-app:push demohoormandcrm-app:latest && docker compose up -d --force-recreate --no-build app && docker image prune -f >/dev/null 2>&1; sleep 8; curl -s http://127.0.0.1:8080/api/version" || { say "starting failed"; exit 1; }
echo
echo "$built" > "$DIR/.demo-pushed"
say "done"
