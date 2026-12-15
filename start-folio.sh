#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$project_root"

command -v node >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] Node.js is not installed or is not available on PATH.' >&2
    printf '%s\n' 'Install Node.js 20.19 or newer, then run this script again.' >&2
    exit 1
}

node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit((major===20?minor>=19:major>=22&&major<=25)?0:1)" >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] Node.js 20.19 or newer on a supported release (20, 22-25) is required.' >&2
    printf 'Current version: ' >&2
    node --version >&2
    exit 1
}

command -v npm >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] npm is not installed or is not available on PATH.' >&2
    exit 1
}

bash "$project_root/scripts/configure-env.sh"

backend_port=3002
if [[ -f .env ]]; then
    while IFS='=' read -r name value; do
        if [[ "$name" == 'PORT' ]]; then
            value="${value%$'\r'}"
            if [[ "$value" =~ ^[0-9]+$ ]]; then
                backend_port="$value"
            fi
        fi
    done < .env
fi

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
printf 'Backend:  http://127.0.0.1:%s\n' "$backend_port"
printf '%s\n' 'Press Ctrl+C to stop.'
printf '\n'

npm run dev
