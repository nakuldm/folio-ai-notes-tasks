#!/usr/bin/env bash
set -euo pipefail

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

existing_key="$(read_env_value FREELLMAPI_API_KEY)"
if [[ -n "$existing_key" && ! "$existing_key" =~ [Yy]our-[Uu]niversal-[Kk]ey && ! "$existing_key" =~ [Pp]laceholder && ! "$existing_key" =~ [Ee]xample ]]; then
    printf '%s\n' '[SETUP] A local API key is already configured in .env.'
    printf '%s\n' '[SETUP] Delete .env if you want to replace it with another key.'
    exit 0
fi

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

default_base_url="$(read_env_value FREELLMAPI_BASE_URL)"
if [[ -z "$default_base_url" ]]; then
    default_base_url='http://127.0.0.1:31415/v1'
fi
printf '%s' "FreeLLMAPI endpoint [$default_base_url]: "
IFS= read -r base_url
base_url="${base_url#"${base_url%%[![:space:]]*}"}"
base_url="${base_url%"${base_url##*[![:space:]]}"}"
if [[ -z "$base_url" ]]; then
    base_url="$default_base_url"
fi
if [[ ! "$base_url" =~ ^https?:// ]]; then
    printf '%s\n' '[ERROR] The endpoint must be a valid http:// or https:// URL.' >&2
    exit 1
fi

default_model="$(read_env_value FREELLMAPI_MODEL)"
if [[ -z "$default_model" ]]; then
    default_model='auto:fast'
fi
printf '%s' "FreeLLMAPI model [$default_model]: "
IFS= read -r model
model="${model#"${model%%[![:space:]]*}"}"
model="${model%"${model##*[![:space:]]}"}"
if [[ -z "$model" ]]; then
    model="$default_model"
fi

umask 077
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
printf '%s\n' '[SETUP] Your API key was not printed or uploaded.'
