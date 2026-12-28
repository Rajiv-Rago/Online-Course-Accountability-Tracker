#!/usr/bin/env bash
# Disposable local Supabase, optionally with the app and demo data.
#   stack.sh db <name>    database, auth and API with all migrations and demo users
#   stack.sh up <name>    the same, plus the app
#   stack.sh down <name>  remove everything the stack created
# Settings are written to /tmp/acct-<name>/env. All keys are local throwaways.
set -euo pipefail

mode=${1:-}; name=${2:-}
[[ $mode =~ ^(db|up|down)$ && $name =~ ^[a-z0-9][a-z0-9-]{0,20}$ ]] || {
  echo 'Usage: stack.sh db|up|down <name>   (lowercase letters, digits, dashes)' >&2; exit 2; }

here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
dir=/tmp/acct-$name
sb() { npx --yes supabase@3.8.0 --workdir "$dir" "$@"; }

down() {
  local pid='' left
  trap - ERR INT TERM
  if [[ -f $dir/app.pid ]]; then
    pid=$(cat "$dir/app.pid")
    kill -- "-$pid" 2>/dev/null || true
    for _ in $(seq 10); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 1; done
    if kill -0 -- "-$pid" 2>/dev/null; then kill -9 -- "-$pid" 2>/dev/null || true; fi
  fi
  rm -f "$repo/.uat-seed.mjs"
  sb stop --no-backup || true
  # Docker's name filter matches substrings, so compare the full project suffix.
  left=$( { docker ps -a --format '{{.Names}}'; docker volume ls --format '{{.Name}}'; } \
    | grep -E "^supabase_.*_acct-$name\$" || true)
  if [[ -n $left ]]; then
    echo "Not removed; $dir is kept so you can run down again:" >&2; echo "$left" >&2; return 1
  fi
  rm -rf "$dir"
}

if [[ $mode == down ]]; then
  [[ -f $dir/supabase/config.toml ]] || { echo "No stack named $name" >&2; exit 1; }
  down; echo "Removed $name"; exit 0
fi

if [[ $mode == up ]]; then
  # Next.js loads these itself, so real keys would reach the test app.
  for f in .env .env.local .env.development .env.development.local; do
    [[ ! -e $repo/$f ]] || { echo "$repo/$f exists: use a worktree without it" >&2; exit 1; }
  done
fi
[[ ! -e $dir ]] || { echo "$dir already exists: pick another name or run down" >&2; exit 1; }
read -r api db shadow app < <(python3 - <<'PY'
import socket
s=[socket.socket() for _ in range(4)]
for x in s: x.bind(('127.0.0.1',0))
print(*[x.getsockname()[1] for x in s])
PY
)
mkdir -p "$dir/supabase"
cp -r "$repo/supabase/migrations" "$dir/supabase/"
cat > "$dir/supabase/config.toml" <<TOML
project_id = "acct-$name"
[api]
port = $api
[db]
port = $db
shadow_port = $shadow
major_version = 17
[db.seed]
enabled = false
[auth]
site_url = "http://localhost:$app"
TOML
trap 'echo "Start failed; cleaning up" >&2; down; exit 1' ERR INT TERM

sb start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >"$dir/supabase.log" 2>&1 \
  || { tail -20 "$dir/supabase.log" >&2; false; }
sb status -o env 2>/dev/null > "$dir/status"
value() { sed -nE "s/^$1=\"?([^\"]*)\"?$/\1/p" "$dir/status"; }

cat > "$dir/env" <<ENV
NEXT_PUBLIC_SUPABASE_URL=$(value API_URL)
NEXT_PUBLIC_SUPABASE_ANON_KEY=$(value ANON_KEY)
SUPABASE_SERVICE_ROLE_KEY=$(value SERVICE_ROLE_KEY)
DATABASE_URL=$(value DB_URL)
NEXT_PUBLIC_APP_URL=http://localhost:$app
CRON_SECRET=local-cron-secret
ENV

cp "$here/seed.mjs" "$repo/.uat-seed.mjs"
( cd "$repo" && env $(cat "$dir/env") node .uat-seed.mjs ) || { rm -f "$repo/.uat-seed.mjs"; false; }
rm -f "$repo/.uat-seed.mjs"

if [[ $mode == up ]]; then
  # A clean environment keeps real AI and email keys out of the app.
  ( cd "$repo" && setsid sh -c 'echo $$ > "$1/app.pid"; shift; exec "$@"' _ "$dir" \
      env -i HOME="$HOME" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 $(cat "$dir/env") \
      npx next dev -p "$app" >"$dir/app.log" 2>&1 & )
  for _ in $(seq 60); do
    curl -fsS -o /dev/null "http://localhost:$app/login" 2>/dev/null && break
    sleep 1
  done
  curl -fsS -o /dev/null "http://localhost:$app/login" || { tail -20 "$dir/app.log" >&2; false; }
  echo "App: http://localhost:$app"
fi
echo "Settings: $dir/env"
