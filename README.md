# Folio — AI-Powered Notes & Tasks

Folio is a minimalist, Apple-inspired notes and task manager with AI-assisted writing and task planning. It works with OpenAI-compatible APIs and with the native Anthropic and Google Gemini APIs.

## No API key is included

This repository never contains an API key. The launcher asks for a key on first run, masks the input, saves it only to a local `.env` file, and restricts that file to the current user. All `.env*` variants are excluded from Git except the key-free `.env.example` template.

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
- Access to one of the supported AI APIs

## Supported AI APIs

| Provider kind | API format | Default base URL | Default model |
| --- | --- | --- | --- |
| `openai-compatible` | OpenAI Chat Completions-compatible API | `https://api.openai.com/v1` | `gpt-4o-mini` |
| `anthropic` | Native Anthropic Messages API | `https://api.anthropic.com/v1` | `claude-haiku-5-5` |
| `gemini` | Native Google Gemini `generateContent` API | `https://generativelanguage.googleapis.com/v1beta` | `gemini-3.8-flash` |

The OpenAI-compatible option supports OpenAI, OpenRouter, Groq, Together, local inference servers, and other services that implement the Chat Completions API with bearer authentication.

Folio uses port `3002` for its own API so it does not conflict with common local inference servers.

## Quick start

### Windows

Double-click:

```text
start-folio.bat
```

On the first launch, the script asks for:

1. The AI provider
2. Your API key
3. The API base URL
4. The model name

### macOS / Linux

```bash
bash start-folio.sh
```

The same first-run prompts are shown, and terminal key input is hidden.

The setup writes the canonical `AI_*` variables to `.env`. If your key contains characters that `.env` cannot represent losslessly, it is stored as UTF-8 base64 in `AI_API_KEY_BASE64` instead.

## Manual start

The launchers are recommended because they mask key input and restrict the local `.env` permissions. If you configure the file manually, protect it before adding a key.

Windows PowerShell:

```powershell
Copy-Item .env.example .env
$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls .env /reset
icacls .env /inheritance:r
icacls .env /grant:r "${currentUser}:(F)"
# Edit .env, then run:
npm run install:all
npm run dev
```

macOS / Linux:

```bash
umask 077
cp .env.example .env
chmod 600 .env
# Edit .env, then run:
npm run install:all
npm run dev
```

Open:

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3002`

## Configuration

Folio uses these canonical variables:

| Variable | Purpose | Default |
| --- | --- | --- |
| `AI_PROVIDER` | `openai-compatible`, `anthropic`, or `gemini` | Inferred from aliases, otherwise `openai-compatible` |
| `AI_API_KEY` | API key for the selected provider | Required |
| `AI_API_KEY_BASE64` | Lossless UTF-8 base64 fallback for an unusual API key | Not set |
| `AI_BASE_URL` | API base URL (no embedded credentials, query parameters, or fragments; HTTPS is required for non-loopback hosts) | Provider-specific |
| `AI_MODEL` | Model or provider routing name | Provider-specific |
| `PORT` | Folio backend port | `3002` |
| `DATABASE_PATH` | SQLite database path | `./data/folio.db` |

`AI_API_KEY_BASE64` takes precedence over `AI_API_KEY` when it is present. Do not set both unless you intend the encoded value to win.

### Provider aliases

The server also accepts common provider-specific environment variables:

| Provider | Key aliases | Base URL aliases | Model aliases |
| --- | --- | --- | --- |
| OpenAI-compatible | `OPENAI_API_KEY` | `OPENAI_BASE_URL` | `OPENAI_MODEL` |
| Anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL` | `ANTHROPIC_MODEL` |
| Gemini | `GEMINI_API_KEY`, `GOOGLE_API_KEY` | `GEMINI_BASE_URL`, `GOOGLE_GENERATIVE_AI_BASE_URL` | `GEMINI_MODEL`, `GOOGLE_GENERATIVE_AI_MODEL` |

Canonical `AI_*` values take precedence within the selected provider. When `AI_PROVIDER` is not set, Folio infers the provider from the aliases in this order: Anthropic, Gemini, OpenAI-compatible, then legacy FreeLLMAPI.

### Legacy FreeLLMAPI compatibility

Existing FreeLLMAPI configurations continue to work. These legacy variables remain supported as OpenAI-compatible aliases:

- `FREELLMAPI_API_KEY`
- `FREELLMAPI_UNIVERSAL_KEY`
- `FREELLMAPI_BASE_URL`
- `FREELLMAPI_MODEL`

Legacy examples include `http://127.0.0.1:31415/v1` with the `auto:fast` routing model.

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
- Plain HTTP is accepted only for loopback hosts; remote endpoints must use HTTPS so the API key is not sent unencrypted.
- Do not commit an environment file, a database file, or a screenshot containing a key.

## Troubleshooting

### “API key not configured”

Restart Folio after creating or changing `.env`. If needed, delete `.env` and run the launcher again so it prompts for the key.

### Could not verify the AI endpoint

Confirm that the selected provider, base URL, and model are valid for your account. Remote endpoints must use HTTPS. The Test Connection button in Settings reports the provider-specific error without exposing the key.

### Port already in use

Stop the process using port `3002` or `5173`, or change `PORT` in `.env`. When changing `PORT`, also update the Vite proxy target in `client/vite.config.ts`.

## License

MIT
