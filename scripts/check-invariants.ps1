param(
    [ValidateSet("full", "diff")]
    [string]$Scope = "full",
    [switch]$Strict
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Errors = New-Object System.Collections.Generic.List[string]
$Warnings = New-Object System.Collections.Generic.List[string]

function Add-Err([string]$Message) {
    $Errors.Add($Message) | Out-Null
}

function Add-Warn([string]$Message) {
    $Warnings.Add($Message) | Out-Null
}

function Get-NonCommentLines([string]$FilePath, [string]$CommentPrefix) {
    $idx = 0
    foreach ($line in Get-Content -LiteralPath $FilePath -Encoding UTF8) {
        $idx++
        if ($line.TrimStart().StartsWith($CommentPrefix)) {
            continue
        }
        [PSCustomObject]@{ Number = $idx; Text = $line }
    }
}

function Rel([string]$FullPath) {
    if ($FullPath.StartsWith($RepoRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        return $FullPath.Substring($RepoRoot.Length).TrimStart('\', '/') -replace '\\', '/'
    }
    return $FullPath -replace '\\', '/'
}

# 1. Forbidden global keyboard hooks in Cargo manifests and Rust sources
$cargoFiles = @(
    (Join-Path $RepoRoot "Cargo.toml"),
    (Join-Path $RepoRoot "crates\ym-core\Cargo.toml"),
    (Join-Path $RepoRoot "src-tauri\Cargo.toml")
) | Where-Object { Test-Path -LiteralPath $_ }

foreach ($toml in $cargoFiles) {
    $relToml = Rel $toml
    $section = ""
    foreach ($entry in Get-NonCommentLines -FilePath $toml -CommentPrefix "#") {
        if ($entry.Text -match '^\s*\[(.+)\]\s*$') {
            $section = $Matches[1].Trim()
        }
        if ($entry.Text -match '\b(rdev|device_query)\b') {
            Add-Err ("{0}:{1}: forbidden keyboard hook dependency" -f $relToml, $entry.Number)
        }
        $isAndroidReqwestRustls = ($relToml -eq "crates/ym-core/Cargo.toml") -and ($section -eq "target.'cfg(target_os = `"android`")'.dependencies")
        $isDevProfileRustls = ($relToml -eq "Cargo.toml") -and ($section -eq "profile.dev.package.rustls")
        if (($entry.Text -match '\brustls\b') -and -not $isAndroidReqwestRustls -and -not $isDevProfileRustls) {
            Add-Err ("{0}:{1}: rustls is forbidden outside Android; keep native-tls" -f $relToml, $entry.Number)
        }
    }
}

$rustDirs = @(
    (Join-Path $RepoRoot "crates"),
    (Join-Path $RepoRoot "src-tauri\src")
) | Where-Object { Test-Path -LiteralPath $_ }

$rustFiles = foreach ($dir in $rustDirs) {
    Get-ChildItem -LiteralPath $dir -Filter "*.rs" -File -Recurse
}

foreach ($rs in $rustFiles) {
    $relPath = Rel $rs.FullName
    $isApi = $relPath -like "crates/ym-core/src/api/*"
    foreach ($entry in Get-NonCommentLines -FilePath $rs.FullName -CommentPrefix "//") {
        if ($entry.Text -match '\b(SetWindowsHookEx[AW]?|rdev::|device_query::)\b') {
            Add-Err ("{0}:{1}: forbidden global keyboard hook API" -f $relPath, $entry.Number)
        }
        if ($isApi -and $entry.Text -match '#\[\s*serde\s*\([^]]*\buntagged\b') {
            Add-Err ("{0}:{1}: #[serde(untagged)] is forbidden in Yandex API models" -f $relPath, $entry.Number)
        }
    }
}

# 2. Tauri window transparency check
$tauriConfigs = Get-ChildItem -LiteralPath (Join-Path $RepoRoot "src-tauri") -Filter "tauri*.conf.json" -File
foreach ($cfg in $tauriConfigs) {
    $lines = Get-Content -LiteralPath $cfg.FullName -Encoding UTF8
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match '"transparent"\s*:\s*true') {
            Add-Err ("{0}:{1}: transparent=true breaks Alt+Tab and Win key on Windows" -f (Rel $cfg.FullName), ($i + 1))
        }
    }
}

# 3. Required core invariants
$coreCargo = Join-Path $RepoRoot "crates\ym-core\Cargo.toml"
if (Test-Path -LiteralPath $coreCargo) {
    $coreCargoText = Get-Content -LiteralPath $coreCargo -Raw -Encoding UTF8
    if ($coreCargoText -notmatch '"native-tls"') {
        Add-Err "crates/ym-core/Cargo.toml: missing native-tls feature on reqwest"
    }
    if ($coreCargoText -notmatch 'discord-rich-presence\s*=\s*"1\.1') {
        Add-Err "crates/ym-core/Cargo.toml: discord-rich-presence must stay >= 1.1"
    }
}

$mainRs = Join-Path $RepoRoot "src-tauri\src\main.rs"
if (Test-Path -LiteralPath $mainRs) {
    $mainText = Get-Content -LiteralPath $mainRs -Raw -Encoding UTF8
    if ($mainText -notmatch '#!\[windows_subsystem\s*=\s*"windows"\]') {
        Add-Err 'src-tauri/src/main.rs: missing #![windows_subsystem = "windows"]'
    }
}

$discordRs = Join-Path $RepoRoot "crates\ym-core\src\discord\mod.rs"
if (Test-Path -LiteralPath $discordRs) {
    $discordText = Get-Content -LiteralPath $discordRs -Raw -Encoding UTF8
    if ($discordText -notmatch 'DEFAULT_DISCORD_CLIENT_ID:\s*&str\s*=\s*"1578804661425537216"') {
        Add-Err 'crates/ym-core/src/discord/mod.rs: DEFAULT_DISCORD_CLIENT_ID changed or missing'
    }
    if ($discordText -notmatch 'ActivityType::Listening') {
        Add-Err 'crates/ym-core/src/discord/mod.rs: missing ActivityType::Listening'
    }
    if ($discordText -notmatch '\.small_image\("ym_logo"\)') {
        Add-Err 'crates/ym-core/src/discord/mod.rs: missing .small_image("ym_logo")'
    }
}

$dspRs = Join-Path $RepoRoot "crates\ym-core\src\player\dsp.rs"
if (Test-Path -LiteralPath $dspRs) {
    $dspText = Get-Content -LiteralPath $dspRs -Raw -Encoding UTF8
    if ($dspText -notmatch 'self\.has_eq_boost\s*\{\s*0\.5\s*\}') {
        Add-Err 'crates/ym-core/src/player/dsp.rs: missing -6 dB (0.5) pre-amp on EQ boost'
    }
    if ($dspText -notmatch 'fn\s+apply_limiter\(' -or $dspText -notmatch 'self\.apply_limiter\(') {
        Add-Err 'crates/ym-core/src/player/dsp.rs: missing post-limiter apply_limiter()'
    }
}

# 4. Diff-only warnings for newly added unwrap/expect in Rust files
if ($Scope -eq "diff") {
    Push-Location $RepoRoot
    try {
        $diffLines = & git diff --unified=0 -- '*.rs' 2>$null
        $currentFile = ""
        foreach ($line in $diffLines) {
            if ($line -match '^\+\+\+ b/(.+)$') {
                $currentFile = $Matches[1]
                continue
            }
            if ($line -match '^\+([^+].*)$') {
                $added = $Matches[1]
                if ($added.TrimStart().StartsWith("//")) { continue }
                if ($added -match '\.(unwrap|expect)\(') {
                    Add-Warn ("{0}: new unwrap/expect added: {1}" -f $currentFile, $added.Trim())
                }
            }
        }
    } finally {
        Pop-Location
    }
}

# 5. Android UI assets sync check (ui/* must match src-tauri/gen/android/app/src/main/assets/*)
$androidAssetsDir = Join-Path $RepoRoot "src-tauri\gen\android\app\src\main\assets"
if (Test-Path -LiteralPath $androidAssetsDir) {
    $sharedAssets = @("index.html", "app.js", "styles.css", "android.css", "mobile.js", "mobile.css", "features.js", "features.css", "wave-field-renderer.js", "wave-visualizer.js")
    foreach ($asset in $sharedAssets) {
        $srcPath = Join-Path $RepoRoot ("ui\" + $asset)
        $dstPath = Join-Path $androidAssetsDir $asset
        if (Test-Path -LiteralPath $srcPath) {
            if (-not (Test-Path -LiteralPath $dstPath)) {
                Add-Err ("Android asset missing: src-tauri/gen/android/app/src/main/assets/{0}" -f $asset)
            } elseif ((Get-FileHash -LiteralPath $srcPath).Hash -ne (Get-FileHash -LiteralPath $dstPath).Hash) {
                Add-Err ("Android asset out of sync with ui/{0}" -f $asset)
            }
        }
    }
}

foreach ($w in $Warnings) {
    Write-Output "WARN: $w"
}
foreach ($e in $Errors) {
    Write-Output "FAIL: $e"
}

if ($Errors.Count -gt 0) {
    Write-Output ("SUMMARY: FAIL ({0} errors, {1} warnings)" -f $Errors.Count, $Warnings.Count)
    exit 1
}
if ($Strict -and $Warnings.Count -gt 0) {
    Write-Output ("SUMMARY: FAIL-STRICT ({0} warnings)" -f $Warnings.Count)
    exit 1
}

Write-Output ("SUMMARY: OK ({0} scope, {1} warnings)" -f $Scope, $Warnings.Count)
exit 0
