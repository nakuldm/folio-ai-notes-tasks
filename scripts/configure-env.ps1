[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $projectRoot '.env'

function Get-EnvValue {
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

$existingKey = Get-EnvValue -Name 'FREELLMAPI_API_KEY'
if (
    -not [string]::IsNullOrWhiteSpace($existingKey) -and
    $existingKey -notmatch '(?i)(your-universal-key|your-key|placeholder|example)'
) {
    Write-Host '[SETUP] A local API key is already configured in .env.'
    Write-Host '[SETUP] Delete .env if you want to replace it with another key.'
    exit 0
}

Write-Host ''
Write-Host 'Folio needs a FreeLLMAPI universal key.'
Write-Host 'The key is saved only in this computer''s .env file and is not uploaded to Git.'
Write-Host ''

$secureKey = Read-Host 'Enter your FreeLLMAPI API key' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
    $apiKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

$apiKey = $apiKey.Trim()
if ([string]::IsNullOrWhiteSpace($apiKey)) {
    throw 'An API key is required. Run start-folio.bat again and enter your key.'
}
if ($apiKey -match '[\r\n]') {
    throw 'The API key contains an invalid line break.'
}

$existingBaseUrl = Get-EnvValue -Name 'FREELLMAPI_BASE_URL'
$defaultBaseUrl = 'http://127.0.0.1:31415/v1'
if (-not [string]::IsNullOrWhiteSpace($existingBaseUrl)) {
    $defaultBaseUrl = $existingBaseUrl
}

$baseUrl = Read-Host "FreeLLMAPI endpoint [$defaultBaseUrl]"
$baseUrl = $baseUrl.Trim()
if ([string]::IsNullOrWhiteSpace($baseUrl)) {
    $baseUrl = $defaultBaseUrl
}

$uri = $null
if (
    -not [Uri]::TryCreate($baseUrl, [UriKind]::Absolute, [ref]$uri) -or
    $uri.Scheme -notin @('http', 'https')
) {
    throw 'The endpoint must be a valid absolute http:// or https:// URL.'
}
if (-not [string]::IsNullOrWhiteSpace($uri.UserInfo)) {
    throw 'The endpoint must not contain credentials in its URL.'
}

$existingModel = Get-EnvValue -Name 'FREELLMAPI_MODEL'
$defaultModel = 'auto:fast'
if (-not [string]::IsNullOrWhiteSpace($existingModel)) {
    $defaultModel = $existingModel
}

$model = Read-Host "FreeLLMAPI model [$defaultModel]"
$model = $model.Trim()
if ([string]::IsNullOrWhiteSpace($model)) {
    $model = $defaultModel
}
if ($model -match '[\r\n]') {
    throw 'The model name contains an invalid line break.'
}

$lines = @(
    '# Local Folio configuration. This file is excluded from Git.'
    "FREELLMAPI_API_KEY=$apiKey"
    "FREELLMAPI_BASE_URL=$baseUrl"
    "FREELLMAPI_MODEL=$model"
    'PORT=3002'
    'NODE_ENV=development'
    'DATABASE_PATH=./data/folio.db'
    ''
)

$utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText($envPath, ($lines -join [Environment]::NewLine), $utf8WithoutBom)

$apiKey = $null
$secureKey = $null

Write-Host ''
Write-Host '[SETUP] Saved the local configuration to .env.'
Write-Host '[SETUP] Your API key was not printed or uploaded.'
