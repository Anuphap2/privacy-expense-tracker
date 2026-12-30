param(
    [string]$Notes = "อัปเดตเวอร์ชันใหม่และปรับปรุงประสิทธิภาพ",
    [switch]$SkipGradle,
    [switch]$SkipGitHubRelease
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$AndroidDir = Join-Path $RepoRoot "android"
$GradleFile = Join-Path $AndroidDir "app\build.gradle.kts"
$ApkPath = Join-Path $AndroidDir "app\build\outputs\apk\release\app-release.apk"
$DownloadsDir = Join-Path $RepoRoot "public\downloads"

$gradleText = Get-Content -Path $GradleFile -Raw
$codeMatch = [regex]::Match($gradleText, 'versionCode\s*=\s*(\d+)')
$nameMatch = [regex]::Match($gradleText, 'versionName\s*=\s*"([^"]+)"')
if (-not $codeMatch.Success -or -not $nameMatch.Success) {
    throw "Could not parse versionCode / versionName from $GradleFile"
}
$versionCode = [int]$codeMatch.Groups[1].Value
$versionName = $nameMatch.Groups[1].Value

if (-not $SkipGradle) {
    $env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
    $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
    $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
    Push-Location $AndroidDir
    try {
        & "$env:LOCALAPPDATA\gradle-8.11.1\bin\gradle.bat" testDebugUnitTest assembleRelease --no-daemon --stacktrace
        if ($LASTEXITCODE -ne 0) { throw "Gradle build failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path $ApkPath)) {
    throw "Release APK not found at $ApkPath"
}

$hash = (Get-FileHash -Path $ApkPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sizeBytes = (Get-Item $ApkPath).Length

New-Item -ItemType Directory -Force -Path $DownloadsDir | Out-Null
$targetApk = Join-Path $DownloadsDir "dogsearch-latest.apk"
Copy-Item -Path $ApkPath -Destination $targetApk -Force

$metadata = [ordered]@{
    versionCode = $versionCode
    versionName = $versionName
    downloadUrl = "/downloads/dogsearch-latest.apk"
    sha256      = $hash
    sizeBytes   = $sizeBytes
    notes       = $Notes
    publishedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
}
$jsonPath = Join-Path $DownloadsDir "latest.json"
$jsonText = $metadata | ConvertTo-Json -Depth 3
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($jsonPath, $jsonText, $utf8NoBom)

Write-Host "Prepared OTA package: v$versionName (code $versionCode), $([math]::Round($sizeBytes / 1MB, 2)) MB, sha256=$hash"

Push-Location $RepoRoot
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
    npx wrangler deploy
    if ($LASTEXITCODE -ne 0) { throw "Wrangler deploy failed" }

    if (-not $SkipGitHubRelease) {
        gh release upload android-latest "$targetApk#DogSearch.apk" "$jsonPath#latest.json" --clobber
    }
} finally {
    Pop-Location
}

Write-Host "Published DogSearch Android v$versionName (code $versionCode) for In-App OTA update!"
