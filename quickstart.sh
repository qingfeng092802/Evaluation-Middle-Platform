#!/usr/bin/env bash
# Evaluation Middle Platform Quickstart (macOS / Linux)
# Checks Docker -> Starts PostgreSQL -> Ensures .env -> Installs deps (if needed)
# -> Runs DB migrations -> Runs idempotent seed -> Launches full stack (dev:all).

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

step() {
  printf '\033[36m[quickstart] [%s/6] %s\033[0m\n' "$1" "$2"
}

ok() {
  printf '[quickstart] [OK] %s\n' "$1"
}

info() {
  printf '[quickstart] [INFO] %s\n' "$1"
}

fail() {
  printf '\033[31m[quickstart] [ERR] %s\033[0m\n' "$1" >&2
  exit 1
}

ensure_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    fail "Command '$1' not found. $2"
  fi
}

step "1" "Checking Docker & Node.js toolchain..."
ensure_cmd "docker" "Install Docker Desktop / Engine and start it first."
ensure_cmd "node" "Install Node.js >= 24."
ensure_cmd "npm" "Install npm (bundled with Node.js)."

if ! docker info >/dev/null 2>&1; then
  fail "Docker daemon is not running. Start Docker first and re-run ./quickstart.sh."
fi
ok "Docker daemon ready"

step "2" "Preparing environment configuration (.env)..."
if [ ! -f "$ROOT_DIR/.env" ]; then
  [ -f "$ROOT_DIR/.env.example" ] || fail ".env.example not found in $ROOT_DIR"
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  ok "Created .env from .env.example (default dev credentials applied)"
else
  ok "Existing .env preserved"
fi

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  info "Installing npm dependencies..."
  npm install
fi

step "3" "Starting PostgreSQL 18 container (db)..."
docker compose up -d db

info "Waiting for PostgreSQL pg_isready..."
READY=0
for _ in $(seq 1 120); do
  if docker compose exec -T db pg_isready -U eval -d eval_platform >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 0.5
done
[ "$READY" -eq 1 ] || fail "PostgreSQL did not become ready within 60s."
ok "PostgreSQL is ready on 127.0.0.1:5433/eval_platform"

step "4" "Applying database migrations (npm run db:migrate)..."
npm run db:migrate

step "5" "Seeding demo providers, prices & benchmark dataset (npm run db:seed)..."
npm run db:seed

step "6" "Launching full stack (fixture:18787 + worker + next:3000)..."
if [ -f "$ROOT_DIR/.next/BUILD_ID" ] && [ ! -d "$ROOT_DIR/.next/static/development" ]; then
  info "Cleaning previous production .next artifacts before starting dev server..."
  npm run clean:next
fi

printf '\033[32m[quickstart] [OK] Console: http://127.0.0.1:3000 | API Docs: http://127.0.0.1:3000/api-docs\033[0m\n'
exec npm run dev:all
