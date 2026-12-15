#!/usr/bin/env bash
set -euo pipefail

command -v node >/dev/null 2>&1 || {
    printf '%s\n' '[ERROR] Node.js is not installed or is not available on PATH.' >&2
    exit 1
}

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project_root="$(cd "$script_dir/.." && pwd)"
env_file="$project_root/.env"
temp_file=''

cleanup() {
    if [[ -n "$temp_file" && -f "$temp_file" ]]; then
        rm -f "$temp_file"
    fi
}
trap cleanup EXIT

trim_whitespace() {
    local value="$1"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    printf '%s' "$value"
}

read_env_value() {
    local name="$1"
    local line=''
    if [[ -f "$env_file" ]]; then
        line="$(grep -E "^[[:space:]]*${name}=" "$env_file" | head -n 1 || true)"
    fi
    if [[ -n "$line" ]]; then
        local value="${line#*=}"
        value="$(trim_whitespace "$value")"
        if [[ "$value" == \"*\" && "$value" == *\" ]]; then
            value="${value:1:${#value}-2}"
        elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
            value="${value:1:${#value}-2}"
        fi
        printf '%s' "$value"
    fi
}

resolved_env_value() {
    local name="$1"
    local process_value=''
    if process_value="$(printenv "$name" 2>/dev/null)"; then
        printf '%s' "$process_value"
        return
    fi
    read_env_value "$name"
}

has_resolved_variable() {
    local name="$1"
    if printenv "$name" >/dev/null 2>&1; then
        return 0
    fi
    if [[ -f "$env_file" ]] && grep -Eq "^[[:space:]]*${name}=" "$env_file"; then
        return 0
    fi
    return 1
}

first_resolved_value() {
    local name=''
    local value=''
    for name in "$@"; do
        value="$(resolved_env_value "$name")"
        value="$(trim_whitespace "$value")"
        if [[ -n "$value" ]]; then
            printf '%s' "$value"
            return
        fi
    done
}

has_any_resolved_value() {
    local name=''
    local value=''
    for name in "$@"; do
        value="$(resolved_env_value "$name")"
        if [[ -n "$(trim_whitespace "$value")" ]]; then
            return 0
        fi
    done
    return 1
}

is_usable_api_key() {
    local value="${1:-}"
    local normalized=''
    if [[ -z "$(trim_whitespace "$value")" ]]; then
        return 1
    fi

    normalized="$(printf '%s' "$value" | tr '[:upper:]' '[:lower:]')"
    case "$normalized" in
        your-api-key-here|your-universal-key-here|freellmapi-your-universal-key-here)
            return 1
            ;;
    esac
    return 0
}

is_dotenv_safe_api_key() {
    [[ "$1" =~ ^[A-Za-z0-9._~+/=:@%-]+$ ]]
}

encode_api_key() {
    printf '%s' "$1" | node "$script_dir/api-key-codec.mjs" encode
}

decode_api_key() {
    printf '%s' "$1" | node "$script_dir/api-key-codec.mjs" decode
}

is_safe_base_url() {
    local value="${1:-}"

    # Use Node's WHATWG URL parser so this policy matches the server exactly.
    # The endpoint is passed through the environment and is never printed.
    FOLIO_BASE_URL_TO_VALIDATE="$value" node "$script_dir/validate-base-url.mjs" >/dev/null 2>&1
}

normalize_provider() {
    local value="${1:-}"
    local normalized=''
    normalized="$(printf '%s' "$value" | tr '[:upper:]' '[:lower:]')"
    case "$normalized" in
        openai-compatible|openai)
            printf '%s' 'openai-compatible'
            ;;
        anthropic)
            printf '%s' 'anthropic'
            ;;
        gemini|google-gemini)
            printf '%s' 'gemini'
            ;;
        *)
            return 1
            ;;
    esac
}

provider_label() {
    case "$1" in
        anthropic)
            printf '%s' 'Anthropic (native Messages API)'
            ;;
        gemini)
            printf '%s' 'Google Gemini (native generateContent API)'
            ;;
        *)
            printf '%s' 'OpenAI-compatible API'
            ;;
    esac
}

provider_default_base_url() {
    case "$1" in
        anthropic)
            printf '%s' 'https://api.anthropic.com/v1'
            ;;
        gemini)
            printf '%s' 'https://generativelanguage.googleapis.com/v1beta'
            ;;
        *)
            printf '%s' 'https://api.openai.com/v1'
            ;;
    esac
}

provider_default_model() {
    case "$1" in
        anthropic)
            printf '%s' 'claude-haiku-5-5'
            ;;
        gemini)
            printf '%s' 'gemini-3.8-flash'
            ;;
        *)
            printf '%s' 'gpt-4o-mini'
            ;;
    esac
}

provider_key_aliases() {
    case "$1" in
        anthropic)
            printf '%s' 'ANTHROPIC_API_KEY'
            ;;
        gemini)
            printf '%s' 'GEMINI_API_KEY GOOGLE_API_KEY'
            ;;
        *)
            printf '%s' 'OPENAI_API_KEY'
            ;;
    esac
}

provider_base_aliases() {
    case "$1" in
        anthropic)
            printf '%s' 'ANTHROPIC_BASE_URL'
            ;;
        gemini)
            printf '%s' 'GEMINI_BASE_URL GOOGLE_GENERATIVE_AI_BASE_URL'
            ;;
        *)
            printf '%s' 'OPENAI_BASE_URL'
            ;;
    esac
}

provider_model_aliases() {
    case "$1" in
        anthropic)
            printf '%s' 'ANTHROPIC_MODEL'
            ;;
        gemini)
            printf '%s' 'GEMINI_MODEL GOOGLE_GENERATIVE_AI_MODEL'
            ;;
        *)
            printf '%s' 'OPENAI_MODEL'
            ;;
    esac
}

provider_kind=''
provider_source=''

explicit_provider="$(resolved_env_value AI_PROVIDER)"
if [[ -n "$(trim_whitespace "$explicit_provider")" ]]; then
    if ! provider_kind="$(normalize_provider "$explicit_provider")"; then
        printf '%s\n' "[ERROR] Unsupported AI_PROVIDER '$explicit_provider'. Use openai-compatible, anthropic, or gemini." >&2
        exit 1
    fi
    provider_source='explicit'
elif has_any_resolved_value ANTHROPIC_API_KEY ANTHROPIC_BASE_URL ANTHROPIC_MODEL; then
    provider_kind='anthropic'
    provider_source='alias'
elif has_any_resolved_value GEMINI_API_KEY GOOGLE_API_KEY GEMINI_BASE_URL GOOGLE_GENERATIVE_AI_BASE_URL GEMINI_MODEL GOOGLE_GENERATIVE_AI_MODEL; then
    provider_kind='gemini'
    provider_source='alias'
elif has_any_resolved_value OPENAI_API_KEY OPENAI_BASE_URL OPENAI_MODEL; then
    provider_kind='openai-compatible'
    provider_source='alias'
elif has_any_resolved_value FREELLMAPI_API_KEY FREELLMAPI_UNIVERSAL_KEY FREELLMAPI_BASE_URL FREELLMAPI_MODEL; then
    provider_kind='openai-compatible'
    provider_source='legacy'
else
    printf '\n'
    printf '%s\n' 'Select the AI API that Folio should use:'
    printf '%s\n' '[1] OpenAI-compatible API (OpenAI, OpenRouter, Groq, local servers, and similar)'
    printf '%s\n' '[2] Anthropic (native Messages API)'
    printf '%s\n' '[3] Google Gemini (native generateContent API)'
    printf '%s' 'Provider [1]: '
    IFS= read -r provider_choice
    provider_choice="$(trim_whitespace "$provider_choice" | tr '[:upper:]' '[:lower:]')"
    case "$provider_choice" in
        ''|1|openai-compatible|openai)
            provider_kind='openai-compatible'
            ;;
        2|anthropic)
            provider_kind='anthropic'
            ;;
        3|gemini|google-gemini)
            provider_kind='gemini'
            ;;
        *)
            printf '%s\n' '[ERROR] Choose provider 1, 2, or 3.' >&2
            exit 1
            ;;
    esac
    provider_source='selected'
fi

if [[ "$provider_kind" == 'openai-compatible' && "$provider_source" == 'explicit' ]]; then
    if has_any_resolved_value OPENAI_API_KEY OPENAI_BASE_URL OPENAI_MODEL; then
        provider_source='alias'
    elif has_any_resolved_value FREELLMAPI_API_KEY FREELLMAPI_UNIVERSAL_KEY FREELLMAPI_BASE_URL FREELLMAPI_MODEL; then
        provider_source='legacy'
    fi
fi

if [[ "$provider_source" == 'legacy' ]]; then
    if has_resolved_variable AI_API_KEY_BASE64 || has_any_resolved_value AI_API_KEY AI_BASE_URL AI_MODEL; then
        printf '%s\n' '[ERROR] Legacy FREELLMAPI_* aliases cannot be combined with canonical AI_API_KEY, AI_API_KEY_BASE64, AI_BASE_URL, or AI_MODEL values. Remove the stale values and configure one profile.' >&2
        exit 1
    fi
    printf '%s\n' '[SETUP] Detected the legacy FreeLLMAPI configuration; using the OpenAI-compatible adapter.'
elif [[ "$provider_source" == 'alias' ]]; then
    printf '%s\n' "[SETUP] Detected an existing $(provider_label "$provider_kind") configuration."
fi

if [[ "$provider_source" == 'legacy' ]]; then
    key_aliases=(FREELLMAPI_API_KEY FREELLMAPI_UNIVERSAL_KEY)
    base_aliases=(FREELLMAPI_BASE_URL)
    model_aliases=(FREELLMAPI_MODEL)
else
    read -r -a key_aliases <<< "$(provider_key_aliases "$provider_kind")"
    read -r -a base_aliases <<< "$(provider_base_aliases "$provider_kind")"
    read -r -a model_aliases <<< "$(provider_model_aliases "$provider_kind")"
fi

encoded_key="$(resolved_env_value AI_API_KEY_BASE64)"
encoded_key_is_configured=false
existing_key=''
if has_resolved_variable AI_API_KEY_BASE64; then
    encoded_key_is_configured=true
    existing_key="$(decode_api_key "$encoded_key")"
else
    existing_key="$(first_resolved_value AI_API_KEY "${key_aliases[@]}")"
fi

has_usable_key=false
if is_usable_api_key "$existing_key"; then
    has_usable_key=true
fi
key_was_existing="$has_usable_key"

existing_base_url="$(first_resolved_value AI_BASE_URL "${base_aliases[@]}")"
has_safe_base_url=false
if is_safe_base_url "$existing_base_url"; then
    has_safe_base_url=true
fi

existing_model="$(first_resolved_value AI_MODEL "${model_aliases[@]}")"

api_key=''
if [[ "$has_usable_key" != true ]]; then
    printf '\n'
    printf '%s\n' 'Folio needs an API key for the selected provider.'
    printf '%s\n' 'The key is saved only in this computer'"'"'s .env file and is not uploaded to Git.'
    printf '\n'
    printf '%s' 'Enter your API key: '
    IFS= read -r -s api_key
    printf '\n'

    api_key="$(trim_whitespace "$api_key")"
    if [[ -z "$api_key" ]]; then
        printf '%s\n' '[ERROR] An API key is required. Run start-folio.sh again.' >&2
        exit 1
    fi
    if [[ "$api_key" == *$'\n'* || "$api_key" == *$'\r'* ]]; then
        printf '%s\n' '[ERROR] The API key contains an invalid line break.' >&2
        exit 1
    fi
else
    api_key="$(trim_whitespace "$existing_key")"
fi

default_base_url="$(provider_default_base_url "$provider_kind")"
default_model="$(provider_default_model "$provider_kind")"
if [[ "$provider_source" == 'legacy' ]]; then
    default_base_url='http://127.0.0.1:31415/v1'
    default_model='auto:fast'
fi
if [[ "$has_safe_base_url" == true ]]; then
    default_base_url="$existing_base_url"
fi

base_url="$default_base_url"
if [[ "$has_safe_base_url" != true ]]; then
    printf '\n'
    printf '%s\n' 'Embedded credentials, query parameters, and fragments are not allowed; remote endpoints must use HTTPS.'
    printf '%s' "AI API base URL [$default_base_url]: "
    IFS= read -r base_url
    base_url="$(trim_whitespace "$base_url")"
    if [[ -z "$base_url" ]]; then
        base_url="$default_base_url"
    fi
    if ! is_safe_base_url "$base_url"; then
        printf '%s\n' '[ERROR] The endpoint must be a valid http:// or https:// URL without credentials, query parameters, or fragments. Use https:// for non-loopback hosts.' >&2
        exit 1
    fi
fi

if [[ -n "$(trim_whitespace "$existing_model")" ]]; then
    default_model="$(trim_whitespace "$existing_model")"
fi
model="$default_model"
if [[ "$key_was_existing" != true ]]; then
    printf '%s' "AI model [$default_model]: "
    IFS= read -r model
    model="$(trim_whitespace "$model")"
    if [[ -z "$model" ]]; then
        model="$default_model"
    fi
fi
if [[ "$model" == *$'\n'* || "$model" == *$'\r'* ]]; then
    printf '%s\n' '[ERROR] The model name contains an invalid line break.' >&2
    exit 1
fi

preserved_lines=()
has_port=false
has_node_env=false
has_database_path=false
if [[ -f "$env_file" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
        if [[ "$line" =~ ^[[:space:]]*(AI_PROVIDER|AI_API_KEY_BASE64|AI_API_KEY|AI_BASE_URL|AI_MODEL|OPENAI_API_KEY|OPENAI_BASE_URL|OPENAI_MODEL|ANTHROPIC_API_KEY|ANTHROPIC_BASE_URL|ANTHROPIC_MODEL|GEMINI_API_KEY|GOOGLE_API_KEY|GEMINI_BASE_URL|GOOGLE_GENERATIVE_AI_BASE_URL|GEMINI_MODEL|GOOGLE_GENERATIVE_AI_MODEL|FREELLMAPI_API_KEY|FREELLMAPI_UNIVERSAL_KEY|FREELLMAPI_BASE_URL|FREELLMAPI_MODEL)[[:space:]]*= ]]; then
            continue
        fi
        if [[ "$line" =~ ^[[:space:]]*PORT[[:space:]]*= ]]; then
            has_port=true
        elif [[ "$line" =~ ^[[:space:]]*NODE_ENV[[:space:]]*= ]]; then
            has_node_env=true
        elif [[ "$line" =~ ^[[:space:]]*DATABASE_PATH[[:space:]]*= ]]; then
            has_database_path=true
        fi
        preserved_lines+=("$line")
    done < "$env_file"
fi

umask 077
temp_file="$(mktemp "$project_root/.env.folio.XXXXXX")"
if [[ "${#preserved_lines[@]}" -gt 0 ]]; then
    printf '%s\n' "${preserved_lines[@]}" > "$temp_file"
fi
{
    printf '%s\n' '# Local Folio configuration. This file is excluded from Git.'
    printf 'AI_PROVIDER=%s\n' "$provider_kind"
    if [[ "$key_was_existing" == true && "$encoded_key_is_configured" == true ]]; then
        printf 'AI_API_KEY_BASE64=%s\n' "$(trim_whitespace "$encoded_key")"
    elif is_dotenv_safe_api_key "$api_key"; then
        printf 'AI_API_KEY=%s\n' "$api_key"
    else
        printf 'AI_API_KEY_BASE64=%s\n' "$(encode_api_key "$api_key")"
    fi
    printf 'AI_BASE_URL=%s\n' "$base_url"
    printf 'AI_MODEL=%s\n' "$model"
    if [[ "$has_port" != true ]]; then
        printf '%s\n' 'PORT=3002'
    fi
    if [[ "$has_node_env" != true ]]; then
        printf '%s\n' 'NODE_ENV=development'
    fi
    if [[ "$has_database_path" != true ]]; then
        printf '%s\n' 'DATABASE_PATH=./data/folio.db'
    fi
} >> "$temp_file"
chmod 600 "$temp_file"
mv -f "$temp_file" "$env_file"
temp_file=''
chmod 600 "$env_file"

api_key=''
existing_key=''
encoded_key=''

printf '\n'
printf '%s\n' '[SETUP] Saved the local configuration to .env.'
printf '%s\n' '[SETUP] Restricted .env permissions to your user.'
printf '%s\n' '[SETUP] Your API key was not printed or uploaded.'
