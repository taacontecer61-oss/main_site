$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $root 'release\kwanza-news-server'
$zip = Join-Path $root 'release\kwanza-news-server.zip'

Push-Location $root
try {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "build failed with exit $LASTEXITCODE" }
} finally {
  Pop-Location
}

if (Test-Path (Join-Path $root 'release')) {
  Remove-Item -Recurse -Force (Join-Path $root 'release')
}
New-Item -ItemType Directory -Path $stage | Out-Null

Copy-Item -Recurse (Join-Path $root 'dist') (Join-Path $stage 'dist')
Copy-Item -Recurse (Join-Path $root 'drizzle') (Join-Path $stage 'drizzle')
New-Item -ItemType Directory -Path (Join-Path $stage 'storage\media') | Out-Null
Copy-Item (Join-Path $root 'storage\media\.gitkeep') (Join-Path $stage 'storage\media\.gitkeep')

$files = @(
  'package.json',
  'package-lock.json',
  'server.js',
  'server.cjs',
  'ecosystem.config.cjs',
  'deploy.sh',
  '.env.production.example',
  '.node-version',
  '.nvmrc'
)
foreach ($file in $files) {
  Copy-Item (Join-Path $root $file) (Join-Path $stage $file)
}

$deploy = Join-Path $stage 'deploy.sh'
$text = [IO.File]::ReadAllText($deploy) -replace "`r`n", "`n" -replace "`r", "`n"
$utf8 = New-Object System.Text.UTF8Encoding $false
[IO.File]::WriteAllText($deploy, $text, $utf8)

if (Test-Path $zip) { Remove-Item -Force $zip }
tar -a -c -f $zip -C (Join-Path $root 'release') kwanza-news-server
Write-Output "Release: $stage"
Write-Output "Zip: $zip"
