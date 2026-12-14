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

function Test-UsableApiKey {
    param([AllowNull()][string]$Value)

    return (
        -not [string]::IsNullOrWhiteSpace($Value) -and
        $Value -notmatch '(?i)(your-universal-key|your-key|placeholder|example)'
    )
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

$existingKey = Get-EnvValue -Name 'FREELLMAPI_API_KEY'
$existingBaseUrl = Get-EnvValue -Name 'FREELLMAPI_BASE_URL'
$existingModel = Get-EnvValue -Name 'FREELLMAPI_MODEL'
$hasUsableKey = Test-UsableApiKey -Value $existingKey
$hasSafeBaseUrl = Test-SafeBaseUrl -Value $existingBaseUrl

if ($hasUsableKey -and $hasSafeBaseUrl) {
    Set-PrivateEnvPermissions -Path $envPath
    Write-Host '[SETUP] A local API key is already configured in .env.'
    Write-Host '[SETUP] The local file permissions were restricted to your Windows user.'
    Write-Host '[SETUP] Delete .env if you want to replace it with another key.'
    exit 0
}

if ($hasUsableKey) {
    Write-Host '[SETUP] The existing endpoint is missing or unsafe and will be replaced.'
    Write-Host '[SETUP] Embedded credentials, query parameters, and fragments are not allowed; remote endpoints must use HTTPS.'
    $apiKey = $existingKey
} else {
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
}

$defaultBaseUrl = 'http://127.0.0.1:31415/v1'
if ($hasSafeBaseUrl) {
    $defaultBaseUrl = $existingBaseUrl.Trim()
}

$baseUrl = Read-Host "FreeLLMAPI endpoint [$defaultBaseUrl]"
$baseUrl = $baseUrl.Trim()
if ([string]::IsNullOrWhiteSpace($baseUrl)) {
    $baseUrl = $defaultBaseUrl
}
if (-not (Test-SafeBaseUrl -Value $baseUrl)) {
    throw 'The endpoint must be a valid http:// or https:// URL without credentials, query parameters, or fragments. Use https:// for non-loopback hosts.'
}

$defaultModel = 'auto:fast'
if (-not [string]::IsNullOrWhiteSpace($existingModel)) {
    $defaultModel = $existingModel.Trim()
}

$model = $defaultModel
if (-not $hasUsableKey) {
    $model = Read-Host "FreeLLMAPI model [$defaultModel]"
    $model = $model.Trim()
    if ([string]::IsNullOrWhiteSpace($model)) {
        $model = $defaultModel
    }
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
if (-not (Test-Path -LiteralPath $envPath)) {
    [IO.File]::WriteAllText($envPath, '', $utf8WithoutBom)
}
Set-PrivateEnvPermissions -Path $envPath
[IO.File]::WriteAllText($envPath, ($lines -join [Environment]::NewLine), $utf8WithoutBom)

$apiKey = $null
$secureKey = $null

Write-Host ''
Write-Host '[SETUP] Saved the local configuration to .env.'
Write-Host '[SETUP] Restricted .env permissions to your Windows user.'
Write-Host '[SETUP] Your API key was not printed or uploaded.'
