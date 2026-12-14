#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$project_root"

command -v node >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] Node.js is not installed or is not available on PATH.' >&2
    exit 1
}

command -v npm >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] npm is not installed or is not available on PATH.' >&2
    exit 1
}

bash "$project_root/scripts/configure-env.sh"

if [[ ! -d node_modules/concurrently ]]; then
    printf '%s\n' '[SETUP] Installing root dependencies...'
    npm install
fi

if [[ ! -d server/node_modules/better-sqlite3 ]]; then
    printf '%s\n' '[SETUP] Installing server dependencies...'
    npm --prefix server install
fi

if [[ ! -d client/node_modules/vite ]]; then
    printf '%s\n' '[SETUP] Installing client dependencies...'
    npm --prefix client install
fi

if command -v xdg-open >/dev/null 2>&1; then
    (sleep 4; xdg-open 'http://localhost:5173' >/dev/null 2>&1 || true) &
elif command -v open >/dev/null 2>&1; then
    (sleep 4; open 'http://localhost:5173' >/dev/null 2>&1 || true) &
fi

printf '\n'
printf '%s\n' 'Starting Folio...'
printf '%s\n' 'Frontend: http://localhost:5173'
printf '%s\n' 'Backend:  http://localhost:3002'
printf '%s\n' 'Press Ctrl+C to stop.'
printf '\n'

npm run dev
