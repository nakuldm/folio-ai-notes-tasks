# Folio — AI-Powered Notes & Tasks

Folio is a minimalist, Apple-inspired notes and task manager with AI-assisted writing and task planning. It connects to a local or self-hosted FreeLLMAPI service through its OpenAI-compatible API.

## No API key is included

This repository never contains a FreeLLMAPI key. The launcher asks the user for a key on first run, masks the input, saves it only to a local `.env` file, and restricts that file to the current user. All `.env*` variants are excluded from Git except the key-free `.env.example` template.

## Features

- Real-time AI note furnishing with undo/restore support
- Streaming note transformations: summaries, action items, revision notes, and more
- Natural-language task creation, breakdowns, updates, and weekly planning
- Local SQLite persistence for notes, folders, tags, tasks, subtasks, and preferences
- Global search, keyboard shortcuts, reminders, and light/dark/system themes
- React + Vite frontend and an Express + TypeScript backend

## Requirements

- Node.js 20 or newer
- npm 9 or newer
- A running FreeLLMAPI desktop app or self-hosted server
- A FreeLLMAPI universal key

Common FreeLLMAPI endpoints:

| Service | Endpoint |
| --- | --- |
| FreeLLMAPI desktop app | `http://127.0.0.1:31415/v1` |
| Self-hosted default | `http://localhost:3001/v1` |

Folio uses port `3002` for its own API so it does not conflict with a self-hosted FreeLLMAPI server on port `3001`.

## Quick start

### Windows

Double-click:

```text
start-folio.bat
```

On the first launch, the script asks for:

1. Your FreeLLMAPI API key
2. The FreeLLMAPI endpoint
3. The model name

The key input is masked. The script then saves the local configuration to `.env`, installs dependencies if needed, starts Folio, and opens it in your browser.

### macOS / Linux

```bash
bash start-folio.sh
```

The same first-run prompts are shown, and terminal input is hidden.

## Manual start

The launchers are recommended because they mask key input and restrict the local `.env` permissions. If you configure the file manually, protect it before adding a key.

Windows PowerShell:

```powershell
Copy-Item .env.example .env
$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls .env /reset
icacls .env /inheritance:r
icacls .env /grant:r "${currentUser}:(F)"
# Add your key to .env, then run:
npm run install:all
npm run dev
```

macOS / Linux:

```bash
umask 077
cp .env.example .env
chmod 600 .env
# Add your key to .env, then run:
npm run install:all
npm run dev
```

Open:

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3002`

## Configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `FREELLMAPI_API_KEY` | FreeLLMAPI universal key | Required |
| `FREELLMAPI_BASE_URL` | OpenAI-compatible API base URL (no embedded credentials, query parameters, or fragments; HTTPS is required for non-loopback hosts) | `http://127.0.0.1:31415/v1` |
| `FREELLMAPI_MODEL` | Model or automatic routing mode | `auto:fast` |
| `PORT` | Folio backend port | `3002` |
| `DATABASE_PATH` | SQLite database path | `./data/folio.db` |

To replace a key after the first run, delete `.env` and launch Folio again.

## Verification

```bash
npm run typecheck
npm test
npm run build
```

## Security notes

- All `.env*` variants and local database files are gitignored; only `.env.example` is tracked.
- The launcher never prints the API key or writes it to application logs.
- The generated `.env` is local plaintext so the server can read it, but its permissions are restricted to the current user.
- API endpoints containing embedded credentials, query parameters, or fragments are rejected before the server starts.
- Plain HTTP is accepted only for loopback hosts; remote endpoints must use HTTPS so the universal key is not sent unencrypted.
- Do not commit an environment file, a database file, or a screenshot containing a key.

## Troubleshooting

### “Universal key not configured”

Restart Folio after creating or changing `.env`. If needed, delete `.env` and run the launcher again so it prompts for the key.

### “Could not reach FreeLLMAPI”

Start the FreeLLMAPI desktop app/server and verify that the configured endpoint is correct. Test the endpoint in your browser or with `curl`.

### Port already in use

Stop the process using port `3002` or `5173`, or change `PORT` in `.env`. When changing `PORT`, also update the Vite proxy target in `client/vite.config.ts`.

## License

MIT
