#!/usr/bin/env bash
set -euo pipefail

command -v node >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] Node.js is not installed or is not available on PATH.' >&2
    exit 1
}

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project_root="$(cd "$script_dir/.." && pwd)"
env_file="$project_root/.env"

read_env_value() {
    local name="$1"
    local line=""
    if [[ -f "$env_file" ]]; then
        line="$(grep -E "^[[:space:]]*${name}=" "$env_file" | head -n 1 || true)"
    fi
    if [[ -n "$line" ]]; then
        local value="${line#*=}"
        value="${value#"${value%%[![:space:]]*}"}"
        value="${value%"${value##*[![:space:]]}"}"
        if [[ "$value" == \"*\" && "$value" == *\" ]]; then
            value="${value:1:${#value}-2}"
        elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
            value="${value:1:${#value}-2}"
        fi
        printf '%s' "$value"
    fi
}

is_safe_base_url() {
    local value="${1:-}"

    # Use Node's WHATWG URL parser so this policy matches the server exactly.
    # The endpoint is passed through the environment and is never printed.
    FOLIO_BASE_URL_TO_VALIDATE="$value" node "$script_dir/validate-base-url.mjs" >/dev/null 2>&1
}

existing_key="$(read_env_value FREELLMAPI_API_KEY)"
existing_base_url="$(read_env_value FREELLMAPI_BASE_URL)"
existing_model="$(read_env_value FREELLMAPI_MODEL)"
has_usable_key=false
if [[ -n "$existing_key" && ! "$existing_key" =~ [Yy]our-[Uu]niversal-[Kk]ey && ! "$existing_key" =~ [Pp]laceholder && ! "$existing_key" =~ [Ee]xample ]]; then
    has_usable_key=true
fi
has_safe_base_url=false
if is_safe_base_url "$existing_base_url"; then
    has_safe_base_url=true
fi

if [[ "$has_usable_key" == true && "$has_safe_base_url" == true ]]; then
    chmod 600 "$env_file"
    printf '%s\n' '[SETUP] A local API key is already configured in .env.'
    printf '%s\n' '[SETUP] The local file permissions were restricted to your user.'
    printf '%s\n' '[SETUP] Delete .env if you want to replace it with another key.'
    exit 0
fi

if [[ "$has_usable_key" == true ]]; then
    printf '%s\n' '[SETUP] The existing endpoint is missing or unsafe and will be replaced.'
    printf '%s\n' '[SETUP] Embedded credentials, query parameters, and fragments are not allowed; remote endpoints must use HTTPS.'
    api_key="$existing_key"
else
    printf '\n'
    printf '%s\n' 'Folio needs a FreeLLMAPI universal key.'
    printf '%s\n' 'The key is saved only in this computer'"'"'s .env file and is not uploaded to Git.'
    printf '\n'
    printf '%s' 'Enter your FreeLLMAPI API key: '
    IFS= read -r -s api_key
    printf '\n'

    api_key="${api_key#"${api_key%%[![:space:]]*}"}"
    api_key="${api_key%"${api_key##*[![:space:]]}"}"
    if [[ -z "$api_key" ]]; then
        printf '%s\n' '[ERROR] An API key is required. Run start-folio.sh again.' >&2
        exit 1
    fi
    if [[ "$api_key" == *$'\n'* || "$api_key" == *$'\r'* ]]; then
        printf '%s\n' '[ERROR] The API key contains an invalid line break.' >&2
        exit 1
    fi
fi

default_base_url='http://127.0.0.1:31415/v1'
if [[ "$has_safe_base_url" == true ]]; then
    default_base_url="$existing_base_url"
fi
printf '%s' "FreeLLMAPI endpoint [$default_base_url]: "
IFS= read -r base_url
base_url="${base_url#"${base_url%%[![:space:]]*}"}"
base_url="${base_url%"${base_url##*[![:space:]]}"}"
if [[ -z "$base_url" ]]; then
    base_url="$default_base_url"
fi
if ! is_safe_base_url "$base_url"; then
    printf '%s\n' '[ERROR] The endpoint must be a valid http:// or https:// URL without credentials, query parameters, or fragments. Use https:// for non-loopback hosts.' >&2
    exit 1
fi

default_model='auto:fast'
if [[ -n "$existing_model" ]]; then
    default_model="$existing_model"
fi
model="$default_model"
if [[ "$has_usable_key" != true ]]; then
    printf '%s' "FreeLLMAPI model [$default_model]: "
    IFS= read -r model
    model="${model#"${model%%[![:space:]]*}"}"
    model="${model%"${model##*[![:space:]]}"}"
    if [[ -z "$model" ]]; then
        model="$default_model"
    fi
fi
if [[ "$model" == *$'\n'* || "$model" == *$'\r'* ]]; then
    printf '%s\n' '[ERROR] The model name contains an invalid line break.' >&2
    exit 1
fi

umask 077
touch "$env_file"
chmod 600 "$env_file"
{
    printf '%s\n' '# Local Folio configuration. This file is excluded from Git.'
    printf 'FREELLMAPI_API_KEY=%s\n' "$api_key"
    printf 'FREELLMAPI_BASE_URL=%s\n' "$base_url"
    printf 'FREELLMAPI_MODEL=%s\n' "$model"
    printf '%s\n' 'PORT=3002'
    printf '%s\n' 'NODE_ENV=development'
    printf '%s\n' 'DATABASE_PATH=./data/folio.db'
} > "$env_file"
chmod 600 "$env_file"

api_key=''

printf '\n'
printf '%s\n' '[SETUP] Saved the local configuration to .env.'
printf '%s\n' '[SETUP] Restricted .env permissions to your user.'
printf '%s\n' '[SETUP] Your API key was not printed or uploaded.'
