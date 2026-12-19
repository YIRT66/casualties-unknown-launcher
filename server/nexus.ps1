$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$null=New-Item -ItemType Directory -Force -Path '.\private'
$vault=Join-Path $PSScriptRoot 'private\nexus.windows'
if(!(Test-Path -LiteralPath $vault)){
    $secret=Read-Host '输入有直下权限的 N 网密钥（Windows 当前用户加密保存）' -AsSecureString
    if (!$secret.Length) {throw '未输入密钥。'}
    ConvertFrom-SecureString -SecureString $secret | Set-Content -LiteralPath $vault -Encoding ASCII
} else {
    $secret=Get-Content -LiteralPath $vault -Raw | ForEach-Object {ConvertTo-SecureString -String $_.Trim()}
}
$mod=Read-Host '模组 ID'
$file=Read-Host '文件 ID'
$version=Read-Host '版本号，例如 1.2.0'
if($mod -notmatch '^\d+$' -or $file -notmatch '^\d+$' -or $version -notmatch '^[a-zA-Z0-9_.-]{1,45}$'){throw '请检查 ID 和版本号。'}
if((Read-Host '确认已获得这个文件的分发许可？确认请输入 YES') -cne 'YES'){return}
$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $env:NEXUS_API_KEY=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    & '.\runtime\node.exe' '.\publish.mjs' $mod $file $version '--allowed'
    if ($LASTEXITCODE -ne 0){throw '本次入库未成功。'}
} finally {
    $env:NEXUS_API_KEY=$null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $secret.Dispose()
}
