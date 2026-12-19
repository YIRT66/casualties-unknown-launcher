$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$config = Get-Content -Raw -Encoding UTF8 -LiteralPath '.\config.json' | ConvertFrom-Json
$address = Read-Host "玩家使用的公网地址，例如 https://cu.example.com 或 http://服务器IP:$($config.port)"
$uri = $null
if (![Uri]::TryCreate($address.Trim(), [UriKind]::Absolute, [ref]$uri) -or $uri.Scheme -notin 'http','https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) { throw '地址格式无效。' }
$config.publicUrl = $uri.AbsoluteUri.TrimEnd('/')
$config | ConvertTo-Json | Set-Content -LiteralPath '.\config.json' -Encoding UTF8
& '.\runtime\node.exe' --input-type=module -e "import {writeSettings} from './server.mjs';writeSettings()"
if ($LASTEXITCODE -ne 0) { throw '生成客户端配置失败。' }
$release=Get-ChildItem -LiteralPath '.\files' -File -Filter 'client-*.zip' | Where-Object {$_.BaseName -match '^client-\d+\.\d+\.\d+$'} | Sort-Object -Descending -Property @{Expression={[version]$_.BaseName.Substring(7)}} | Select-Object -First 1
if (!$release) { throw '缺少客户端发行包。' }
$target=Join-Path $PSScriptRoot ('players-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip')
Copy-Item -LiteralPath $release.FullName -Destination $target -ErrorAction Stop
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$zip=[IO.Compression.ZipFile]::Open($target,[IO.Compression.ZipArchiveMode]::Update)
try {
    $exe=$zip.Entries | Where-Object {$_.FullName -match '\.exe$'} | Select-Object -First 1
    if (!$exe) { throw '客户端包中缺少可执行文件。' }
    $name=$exe.FullName.Substring(0,$exe.FullName.Length-$exe.Name.Length)+'server.txt'
    if ($zip.GetEntry($name)) { $zip.GetEntry($name).Delete() }
    $null=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $PSScriptRoot 'server.txt'),$name)
} finally { $zip.Dispose() }
Write-Host ('已生成玩家包 ' + $target) -ForegroundColor Green
Write-Host '启动或重启 start.cmd 即可提供下载服务。只将 players-*.zip 发给玩家。'
