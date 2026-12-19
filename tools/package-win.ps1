param([string]$ReleaseRoot='')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version=(Get-Content -Raw -Encoding UTF8 -LiteralPath 'package.json'|ConvertFrom-Json).version
if (!$ReleaseRoot){$ReleaseRoot="release\v$version"}
$directory=(Resolve-Path -LiteralPath $ReleaseRoot).Path
$client=Join-Path $directory '未知伤亡启动器'
$zip=Join-Path $directory 'CU-Launcher-Windows-x64.zip'
$server=Join-Path $directory 'CU-Server-Windows-x64'
$cml='F:\steam\steamapps\common\Casualties Unknown\CasualtiesModLoader\release\first-release\CasualtiesModLoader-v1.0.0.zip'
$node=(Get-Command node.exe).Source
if((Get-AuthenticodeSignature -FilePath $node).Status -ne 'Valid'){throw '未通过 Node.js 运行时签名检查。'}
if(!(Test-Path -LiteralPath $cml)){throw '未找到本机 CML 发行包。'}
if ((Get-Item -LiteralPath (Join-Path $client '未知伤亡启动器.exe')).VersionInfo.ProductVersion -ne $version){throw '客户端与源码版本不一致，请先重新编译。'}
Copy-Item -LiteralPath 'node_modules\@fontsource\silkscreen\LICENSE' -Destination (Join-Path $client 'Silkscreen-OFL.txt') -Force
Copy-Item -LiteralPath 'README.md' -Destination (Join-Path $client '使用说明.md') -Force
Copy-Item -LiteralPath 'node_modules\@jitl\quickjs-wasmfile-release-sync\LICENSE' -Destination (Join-Path $client 'QuickJS-LICENSE.txt') -Force
Get-Content -Raw -Encoding UTF8 -LiteralPath 'node_modules/opencc-js/LICENSE','node_modules/opencc-js/THIRD_PARTY_LICENSES.md' | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $client 'OpenCC-LICENSE.txt')
$clientFiles=@('未知伤亡启动器.exe','WebView2Loader.dll','使用说明.md','Silkscreen-OFL.txt','QuickJS-LICENSE.txt','OpenCC-LICENSE.txt') | ForEach-Object {Join-Path $client $_}
Compress-Archive -LiteralPath $clientFiles -DestinationPath $zip -Force
$hashes=Join-Path $directory 'SHA256SUMS.txt'
$lines=@($zip,$clientFiles[0],$clientFiles[1]) | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant()+'  '+[IO.Path]::GetFileName($_) }
[IO.File]::WriteAllLines($hashes,[string[]]$lines,[Text.UTF8Encoding]::new($false))
$null=New-Item -ItemType Directory -Force -Path "$server\files","$server\runtime"
$allowed=@('config.json','start.cmd','setup.cmd','setup.ps1','server.mjs','translator.mjs','nexus.cmd','nexus.ps1','publish.cmd','publish.mjs','部署说明.md')
foreach($file in $allowed){
    $dest=Join-Path $server $file
    if($file.EndsWith('.ps1')){
        $src=Get-Content -Raw -Encoding UTF8 -LiteralPath "server\$file"
        [IO.File]::WriteAllText($dest,$src,[Text.UTF8Encoding]::new($true))
    }elseif($file.EndsWith('.cmd')){
        $src=Get-Content -Raw -Encoding UTF8 -LiteralPath "server\$file"
        [IO.File]::WriteAllText($dest,($src -replace "\r?\n","\r\n"),[Text.Encoding]::ASCII)
    }else{Copy-Item -LiteralPath "server\$file" -Destination $dest -Force}
}
Copy-Item -LiteralPath $node -Destination "$server\runtime\node.exe" -Force
Copy-Item -LiteralPath (Join-Path (Split-Path $node -Parent) 'LICENSE') -Destination "$server\runtime\LICENSE" -Force
Copy-Item -LiteralPath $cml -Destination "$server\files\cml-1.0.0.zip" -Force
Copy-Item -LiteralPath $zip -Destination "$server\files\client-$version.zip" -Force
$serverZip=Join-Path $directory 'CU-Server-Windows-x64.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$stream=[IO.File]::Open($serverZip,[IO.FileMode]::Create)
try{
    $archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
    try{
        foreach($item in ($allowed+@("files\client-$version.zip",'files\cml-1.0.0.zip','runtime\node.exe','runtime\LICENSE'))){
            $null=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $server $item),$item.Replace('\','/'))
        }
    }finally{$archive.Dispose()}
}finally{$stream.Dispose()}
Get-Item -LiteralPath $zip,$hashes,$serverZip | Format-Table Name,Length,LastWriteTime
