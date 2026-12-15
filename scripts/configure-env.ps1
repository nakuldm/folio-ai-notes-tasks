[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

trap {
    [Console]::Error.WriteLine("[ERROR] $($_.Exception.Message)")
    exit 1
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js is not installed or is not available on PATH.'
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $projectRoot '.env'

$script:RedirectedInput = $null
$script:RedirectedInputIndex = 0
if ([Console]::IsInputRedirected) {
    $redirectedLines = @()
    while ($null -ne ($redirectedLine = [Console]::In.ReadLine())) {
        $redirectedLines += $redirectedLine
    }
    $script:RedirectedInput = $redirectedLines
}

function Read-InputLine {
    param([Parameter(Mandatory = $true)][string]$Prompt)

    if ($null -ne $script:RedirectedInput) {
        Write-Host -NoNewline ($Prompt + ': ')
        Write-Host ''
        if ($script:RedirectedInputIndex -ge $script:RedirectedInput.Count) {
            return ''
        }
        $value = $script:RedirectedInput[$script:RedirectedInputIndex]
        $script:RedirectedInputIndex += 1
        return $value
    }

    return Read-Host $Prompt
}

function Get-EnvFileValue {
    param([Parameter(Mandatory = $true)][string]$Name)

    if (-not (Test-Path -LiteralPath $envPath)) {
        return $null
    }

    $escapedName = [regex]::Escape($Name)
    $line = Get-Content -LiteralPath $envPath |
        Where-Object { $_ -match "^\s*$escapedName\s*=" } |
        Select-Object -First 1

    if ($null -eq $line) {
        return $null
    }

    $value = ($line -split '=', 2)[1].Trim()
    if ($value.Length -ge 2) {
        $first = $value[0]
        $last = $value[$value.Length - 1]
        if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
            $value = $value.Substring(1, $value.Length - 2)
        }
    }

    return $value
}

function Get-ResolvedEnvValue {
    param([Parameter(Mandatory = $true)][string]$Name)

    $processValue = [Environment]::GetEnvironmentVariable($Name, 'Process')
    if ($null -ne $processValue) {
        return $processValue
    }

    return Get-EnvFileValue -Name $Name
}

function Find-FirstResolvedValue {
    param([Parameter(Mandatory = $true)][string[]]$Names)

    foreach ($name in $Names) {
        $value = Get-ResolvedEnvValue -Name $name
        if (-not [string]::IsNullOrWhiteSpace($value)) {
            return $value.Trim()
        }
    }

    return $null
}

function Test-AnyResolvedValue {
    param([Parameter(Mandatory = $true)][string[]]$Names)

    foreach ($name in $Names) {
        $value = Get-ResolvedEnvValue -Name $name
        if (-not [string]::IsNullOrWhiteSpace($value)) {
            return $true
        }
    }

    return $false
}

function Test-UsableApiKey {
    param([AllowNull()][string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $false
    }

    $normalized = $Value.Trim().ToLowerInvariant()
    $knownPlaceholders = @(
        'your-api-key-here',
        'your-universal-key-here',
        'freellmapi-your-universal-key-here'
    )
    return $knownPlaceholders -notcontains $normalized
}

function ConvertFrom-Base64Utf8 {
    param([AllowNull()][string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $null
    }

    try {
        $bytes = [Convert]::FromBase64String($Value.Trim())
        $strictUtf8 = New-Object System.Text.UTF8Encoding($false, $true)
        return $strictUtf8.GetString($bytes)
    }
    catch {
        throw 'AI_API_KEY_BASE64 is not valid UTF-8 base64 data.'
    }
}

function ConvertTo-Base64Utf8 {
    param([Parameter(Mandatory = $true)][string]$Value)

    $bytes = [Text.Encoding]::UTF8.GetBytes($Value)
    return [Convert]::ToBase64String($bytes)
}

function Test-DotenvSafeApiKey {
    param([Parameter(Mandatory = $true)][string]$Value)

    return $Value -match '^[A-Za-z0-9._~+/=:@%-]+$'
}

function Read-ApiKeyInput {
    if ($null -ne $script:RedirectedInput) {
        return Read-InputLine -Prompt 'Enter your API key'
    }

    $secureKey = Read-Host 'Enter your API key' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

function Test-SafeBaseUrl {
    param([AllowNull()][string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $false
    }

    $previousValue = [Environment]::GetEnvironmentVariable(
        'FOLIO_BASE_URL_TO_VALIDATE',
        'Process'
    )
    $nativePreferenceExists = Test-Path Variable:PSNativeCommandUseErrorActionPreference
    if ($nativePreferenceExists) {
        $nativePreference = $PSNativeCommandUseErrorActionPreference
        $PSNativeCommandUseErrorActionPreference = $false
    }

    try {
        [Environment]::SetEnvironmentVariable(
            'FOLIO_BASE_URL_TO_VALIDATE',
            $Value.Trim(),
            'Process'
        )
        & node (Join-Path $projectRoot 'scripts/validate-base-url.mjs') 2>$null | Out-Null
        return $LASTEXITCODE -eq 0
    }
    finally {
        [Environment]::SetEnvironmentVariable(
            'FOLIO_BASE_URL_TO_VALIDATE',
            $previousValue,
            'Process'
        )
        if ($nativePreferenceExists) {
            $PSNativeCommandUseErrorActionPreference = $nativePreference
        }
    }
}

function Set-PrivateEnvPermissions {
    param([Parameter(Mandatory = $true)][string]$Path)

    $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

    $null = & icacls.exe $Path '/reset' 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not reset .env permissions before restricting access.'
    }

    $null = & icacls.exe $Path '/inheritance:r' 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not disable inherited permissions on .env.'
    }

    $null = & icacls.exe $Path '/grant:r' "${currentUser}:(F)" 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not restrict .env permissions to the current Windows user.'
    }
}

function Get-ProviderSpec {
    param([Parameter(Mandatory = $true)][string]$Kind)

    switch ($Kind) {
        'anthropic' {
            return @{
                Kind = 'anthropic'
                Label = 'Anthropic (native Messages API)'
                DefaultBaseUrl = 'https://api.anthropic.com/v1'
                DefaultModel = 'claude-haiku-5-5'
                KeyAliases = @('ANTHROPIC_API_KEY')
                BaseAliases = @('ANTHROPIC_BASE_URL')
                ModelAliases = @('ANTHROPIC_MODEL')
            }
        }
        'gemini' {
            return @{
                Kind = 'gemini'
                Label = 'Google Gemini (native generateContent API)'
                DefaultBaseUrl = 'https://generativelanguage.googleapis.com/v1beta'
                DefaultModel = 'gemini-3.8-flash'
                KeyAliases = @('GEMINI_API_KEY', 'GOOGLE_API_KEY')
                BaseAliases = @('GEMINI_BASE_URL', 'GOOGLE_GENERATIVE_AI_BASE_URL')
                ModelAliases = @('GEMINI_MODEL', 'GOOGLE_GENERATIVE_AI_MODEL')
            }
        }
        default {
            return @{
                Kind = 'openai-compatible'
                Label = 'OpenAI-compatible API'
                DefaultBaseUrl = 'https://api.openai.com/v1'
                DefaultModel = 'gpt-4o-mini'
                KeyAliases = @('OPENAI_API_KEY')
                BaseAliases = @('OPENAI_BASE_URL')
                ModelAliases = @('OPENAI_MODEL')
            }
        }
    }
}

function Get-LegacyProviderSpec {
    return @{
        Kind = 'openai-compatible'
        Label = 'FreeLLMAPI (legacy OpenAI-compatible profile)'
        DefaultBaseUrl = 'http://127.0.0.1:31415/v1'
        DefaultModel = 'auto:fast'
        KeyAliases = @('FREELLMAPI_API_KEY', 'FREELLMAPI_UNIVERSAL_KEY')
        BaseAliases = @('FREELLMAPI_BASE_URL')
        ModelAliases = @('FREELLMAPI_MODEL')
    }
}

function ConvertTo-ProviderKind {
    param([AllowNull()][string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $null
    }

    switch ($Value.Trim().ToLowerInvariant()) {
        'openai-compatible' { return 'openai-compatible' }
        'openai' { return 'openai-compatible' }
        'anthropic' { return 'anthropic' }
        'gemini' { return 'gemini' }
        'google-gemini' { return 'gemini' }
        default {
            throw "Unsupported AI_PROVIDER '$($Value.Trim())'. Use openai-compatible, anthropic, or gemini."
        }
    }
}

function Find-ProviderAlias {
    $providerAliasSets = @(
        @{
            Kind = 'anthropic'
            Source = 'alias'
            Names = @('ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_MODEL')
        },
        @{
            Kind = 'gemini'
            Source = 'alias'
            Names = @(
                'GEMINI_API_KEY',
                'GOOGLE_API_KEY',
                'GEMINI_BASE_URL',
                'GOOGLE_GENERATIVE_AI_BASE_URL',
                'GEMINI_MODEL',
                'GOOGLE_GENERATIVE_AI_MODEL'
            )
        },
        @{
            Kind = 'openai-compatible'
            Source = 'alias'
            Names = @('OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL')
        },
        @{
            Kind = 'openai-compatible'
            Source = 'legacy'
            Names = @(
                'FREELLMAPI_API_KEY',
                'FREELLMAPI_UNIVERSAL_KEY',
                'FREELLMAPI_BASE_URL',
                'FREELLMAPI_MODEL'
            )
        }
    )

    foreach ($set in $providerAliasSets) {
        foreach ($name in $set.Names) {
            $value = Get-ResolvedEnvValue -Name $name
            if (-not [string]::IsNullOrWhiteSpace($value)) {
                return @{
                    Kind = $set.Kind
                    Source = $set.Source
                }
            }
        }
    }

    return $null
}

$explicitProviderValue = Get-ResolvedEnvValue -Name 'AI_PROVIDER'
$providerKind = $null
$providerSource = $null

if (-not [string]::IsNullOrWhiteSpace($explicitProviderValue)) {
    $providerKind = ConvertTo-ProviderKind -Value $explicitProviderValue
    $providerSource = 'explicit'
}
else {
    $providerAlias = Find-ProviderAlias
    if ($null -ne $providerAlias) {
        $providerKind = $providerAlias.Kind
        $providerSource = $providerAlias.Source
    }
}

if ($null -eq $providerKind) {
    Write-Host ''
    Write-Host 'Select the AI API that Folio should use:'
    Write-Host '[1] OpenAI-compatible API (OpenAI, OpenRouter, Groq, local servers, and similar)'
    Write-Host '[2] Anthropic (native Messages API)'
    Write-Host '[3] Google Gemini (native generateContent API)'
    $providerChoice = (Read-InputLine -Prompt 'Provider [1]').Trim().ToLowerInvariant()
    switch ($providerChoice) {
        '' { $providerKind = 'openai-compatible' }
        '1' { $providerKind = 'openai-compatible' }
        'openai-compatible' { $providerKind = 'openai-compatible' }
        'openai' { $providerKind = 'openai-compatible' }
        '2' { $providerKind = 'anthropic' }
        'anthropic' { $providerKind = 'anthropic' }
        '3' { $providerKind = 'gemini' }
        'gemini' { $providerKind = 'gemini' }
        'google-gemini' { $providerKind = 'gemini' }
        default {
            throw 'Choose provider 1, 2, or 3.'
        }
    }
    $providerSource = 'selected'
}

if ($providerKind -eq 'openai-compatible' -and $providerSource -eq 'explicit') {
    if (Test-AnyResolvedValue -Names @('OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL')) {
        $providerSource = 'alias'
    }
    elseif (Test-AnyResolvedValue -Names @('FREELLMAPI_API_KEY', 'FREELLMAPI_UNIVERSAL_KEY', 'FREELLMAPI_BASE_URL', 'FREELLMAPI_MODEL')) {
        $providerSource = 'legacy'
    }
}

$provider = if ($providerSource -eq 'legacy') {
    Get-LegacyProviderSpec
}
else {
    Get-ProviderSpec -Kind $providerKind
}

if ($providerSource -eq 'legacy') {
    $canonicalBase64Key = Get-ResolvedEnvValue -Name 'AI_API_KEY_BASE64'
    if (
        $null -ne $canonicalBase64Key -or
        (Test-AnyResolvedValue -Names @('AI_API_KEY', 'AI_BASE_URL', 'AI_MODEL'))
    ) {
        throw 'Legacy FREELLMAPI_* aliases cannot be combined with canonical AI_API_KEY, AI_API_KEY_BASE64, AI_BASE_URL, or AI_MODEL values. Remove the stale values and configure one profile.'
    }
}

if ($providerSource -eq 'legacy') {
    Write-Host "[SETUP] Detected the legacy FreeLLMAPI configuration; using the OpenAI-compatible adapter."
}
elseif ($providerSource -eq 'alias') {
    Write-Host "[SETUP] Detected an existing $($provider.Label) configuration."
}

$encodedKey = Get-ResolvedEnvValue -Name 'AI_API_KEY_BASE64'
$existingKey = $null
if ($null -ne $encodedKey) {
    $existingKey = ConvertFrom-Base64Utf8 -Value $encodedKey
}
else {
    $keyNames = @('AI_API_KEY') + @($provider.KeyAliases)
    $existingKey = Find-FirstResolvedValue -Names $keyNames
}

$hasUsableKey = Test-UsableApiKey -Value $existingKey
$keyWasExisting = $hasUsableKey

$baseNames = @('AI_BASE_URL') + @($provider.BaseAliases)
$existingBaseUrl = Find-FirstResolvedValue -Names $baseNames
$hasSafeBaseUrl = Test-SafeBaseUrl -Value $existingBaseUrl

$modelNames = @('AI_MODEL') + @($provider.ModelAliases)
$existingModel = Find-FirstResolvedValue -Names $modelNames

if (-not $hasUsableKey) {
    Write-Host ''
    Write-Host 'Folio needs an API key for the selected provider.'
    Write-Host 'The key is saved only in this computer''s .env file and is not uploaded to Git.'
    Write-Host ''

    $apiKey = Read-ApiKeyInput
    $apiKey = $apiKey.Trim()
    if ([string]::IsNullOrWhiteSpace($apiKey)) {
        throw 'An API key is required. Run start-folio.bat again and enter your key.'
    }
    if ($apiKey -match '[\r\n]') {
        throw 'The API key contains an invalid line break.'
    }
}
else {
    $apiKey = $existingKey.Trim()
}

$defaultBaseUrl = $provider.DefaultBaseUrl
if ($providerSource -eq 'legacy') {
    $defaultBaseUrl = 'http://127.0.0.1:31415/v1'
}
if ($hasSafeBaseUrl) {
    $defaultBaseUrl = $existingBaseUrl.Trim()
}

$baseUrl = $defaultBaseUrl
if (-not $hasSafeBaseUrl) {
    Write-Host ''
    Write-Host 'Embedded credentials, query parameters, and fragments are not allowed; remote endpoints must use HTTPS.'
    $baseUrl = (Read-InputLine -Prompt "AI API base URL [$defaultBaseUrl]").Trim()
    if ([string]::IsNullOrWhiteSpace($baseUrl)) {
        $baseUrl = $defaultBaseUrl
    }
    if (-not (Test-SafeBaseUrl -Value $baseUrl)) {
        throw 'The endpoint must be a valid http:// or https:// URL without credentials, query parameters, or fragments. Use https:// for non-loopback hosts.'
    }
}

$defaultModel = $provider.DefaultModel
if ($providerSource -eq 'legacy') {
    $defaultModel = 'auto:fast'
}
if (-not [string]::IsNullOrWhiteSpace($existingModel)) {
    $defaultModel = $existingModel.Trim()
}

$model = $defaultModel
if (-not $keyWasExisting) {
    $model = (Read-InputLine -Prompt "AI model [$defaultModel]").Trim()
    if ([string]::IsNullOrWhiteSpace($model)) {
        $model = $defaultModel
    }
}
if ($model -match '[\r\n]') {
    throw 'The model name contains an invalid line break.'
}

$preservedLines = @()
$hasPort = $false
$hasNodeEnv = $false
$hasDatabasePath = $false
if (Test-Path -LiteralPath $envPath) {
    $aiVariablePattern = '^\s*(AI_PROVIDER|AI_API_KEY_BASE64|AI_API_KEY|AI_BASE_URL|AI_MODEL|OPENAI_API_KEY|OPENAI_BASE_URL|OPENAI_MODEL|ANTHROPIC_API_KEY|ANTHROPIC_BASE_URL|ANTHROPIC_MODEL|GEMINI_API_KEY|GOOGLE_API_KEY|GEMINI_BASE_URL|GOOGLE_GENERATIVE_AI_BASE_URL|GEMINI_MODEL|GOOGLE_GENERATIVE_AI_MODEL|FREELLMAPI_API_KEY|FREELLMAPI_UNIVERSAL_KEY|FREELLMAPI_BASE_URL|FREELLMAPI_MODEL)\s*='
    foreach ($line in Get-Content -LiteralPath $envPath) {
        if ($line -match $aiVariablePattern) {
            continue
        }
        if ($line -match '^\s*PORT\s*=') { $hasPort = $true }
        if ($line -match '^\s*NODE_ENV\s*=') { $hasNodeEnv = $true }
        if ($line -match '^\s*DATABASE_PATH\s*=') { $hasDatabasePath = $true }
        $preservedLines += $line
    }
}

$canonicalLines = @(
    '# Local Folio configuration. This file is excluded from Git.'
    "AI_PROVIDER=$($provider.Kind)"
)
if ($keyWasExisting -and $null -ne $encodedKey) {
    $canonicalLines += "AI_API_KEY_BASE64=$($encodedKey.Trim())"
}
elseif (Test-DotenvSafeApiKey -Value $apiKey) {
    $canonicalLines += "AI_API_KEY=$apiKey"
}
else {
    $canonicalLines += "AI_API_KEY_BASE64=$(ConvertTo-Base64Utf8 -Value $apiKey)"
}
$canonicalLines += "AI_BASE_URL=$baseUrl"
$canonicalLines += "AI_MODEL=$model"

if (-not $hasPort) { $canonicalLines += 'PORT=3002' }
if (-not $hasNodeEnv) { $canonicalLines += 'NODE_ENV=development' }
if (-not $hasDatabasePath) { $canonicalLines += 'DATABASE_PATH=./data/folio.db' }

$allLines = @()
if ($preservedLines.Count -gt 0) {
    $allLines += $preservedLines
}
$allLines += $canonicalLines

$utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
if (-not (Test-Path -LiteralPath $envPath)) {
    [IO.File]::WriteAllText($envPath, '', $utf8WithoutBom)
}
Set-PrivateEnvPermissions -Path $envPath
[IO.File]::WriteAllText($envPath, (($allLines -join [Environment]::NewLine) + [Environment]::NewLine), $utf8WithoutBom)

$apiKey = $null
$existingKey = $null
$encodedKey = $null
$script:RedirectedInput = $null
$redirectedLines = $null

Write-Host ''
Write-Host '[SETUP] Saved the local configuration to .env.'
Write-Host '[SETUP] Restricted .env permissions to your Windows user.'
Write-Host '[SETUP] Your API key was not printed or uploaded.'
