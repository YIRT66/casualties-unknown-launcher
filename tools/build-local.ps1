# 本机已有的 MinGW 环境。标准 MSVC 环境可直接使用 npm run release。
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$base = 'H:\dev\cu-launcher-build'
if (!(Test-Path "$base\cc\gcc.exe")) { throw '此脚本依赖本机 MinGW 工具目录，请参阅 README 的标准构建方法。' }
$env:Path = "$base\cc;C:\ProgramData\mingw64\mingw64\bin;" + $env:Path
$env:TEMP = "$base\tmp"
$env:TMP = $env:TEMP
$env:CARGO_TARGET_DIR = "$base\target"
$env:COMPILER_PATH = "$base\cc"
$env:CFLAGS = '-BH:/dev/cu-launcher-build/cc/'
$env:RUSTFLAGS = '-Clink-self-contained=yes -Clinker=rust-lld -Clinker-flavor=ld.lld'
$env:npm_config_cache = Join-Path $PWD '.work\npm-cache'
$loader = Get-ChildItem "$env:CARGO_HOME\registry\src\*\webview2-com-sys-0.39.1\x64\WebView2Loader.dll" | Select-Object -First 1
if (!$loader) { throw '未找到 WebView2Loader.dll，先运行 cargo fetch。' }
$env:Path = $loader.DirectoryName + ';' + $env:Path
npm run build
if ($LASTEXITCODE) { throw '前端构建失败。' }
$version=(Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
foreach ($dev in @($true, $false)) {
    $dest = if ($dev) { "release\v$version\dev" } else { "release\v$version\未知伤亡启动器" }
    $name = if ($dev) { 'CU-Dev.exe' } else { '未知伤亡启动器.exe' }
    $features = if ($dev) { @() } else { @('--features', 'tauri/custom-protocol') }
    cargo build --manifest-path src-tauri/Cargo.toml --locked --release @features
    if ($LASTEXITCODE) { throw 'Rust 编译失败。' }
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -LiteralPath "$base\target\release\cu-launcher.exe" -Destination (Join-Path $dest $name) -Force
    Copy-Item -LiteralPath $loader.FullName -Destination $dest -Force
}
