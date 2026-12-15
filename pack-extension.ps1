# Собирает расширение в архив для страницы установки на сайте:
#   worker/site/download/kartoteka-extension.zip  и  worker/site/download/extension.json (версия, размер)
# Запуск перед деплоем сайта:  powershell -File pack-extension.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$out = Join-Path $root 'worker/site/download'
$stage = Join-Path ([IO.Path]::GetTempPath()) 'kartoteka-pack'
$files = 'manifest.json', 'popup.html', 'popup.css', 'popup.js', 'icons.js', 'parser.js', 'auth.html', 'auth.js', 'assets', 'icons'

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
$dir = Join-Path $stage 'kartoteka'
New-Item -ItemType Directory -Force $dir | Out-Null
foreach ($f in $files) { Copy-Item (Join-Path $root $f) $dir -Recurse }
New-Item -ItemType Directory -Force $out | Out-Null
$zip = Join-Path $out 'kartoteka-extension.zip'
if (Test-Path $zip) { Remove-Item $zip }
# tar из Windows пишет zip с прямыми слэшами — архив открывается везде
tar.exe -a -c -f $zip -C $stage kartoteka
if ($LASTEXITCODE) { throw 'tar не собрал архив' }
Remove-Item $stage -Recurse -Force

$version = (Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json).version
$info = @{ version = $version; size = (Get-Item $zip).Length; file = 'download/kartoteka-extension.zip' } | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path $out 'extension.json'), $info)
Write-Output "Готово: $zip ($version)"
