$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
function CheckExit { if ($LASTEXITCODE -ne 0) { throw "Fallo del comando anterior (codigo $LASTEXITCODE)." } }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Instala Node.js 22.13 o posterior antes de ejecutar." }
node -e "if(Number(process.versions.node.split('.')[0])<22) process.exit(1)"
CheckExit
if (-not (Test-Path "node_modules/vite/bin/vite.js")) {
  Write-Host "Instalando dependencias del repositorio con el lockfile..."
  npx.cmd --yes pnpm@11.25.0 install --frozen-lockfile
  CheckExit
}
$toolDir = Join-Path $env:LOCALAPPDATA "SpeakDent-Staging\playwright-1.51.1"
$module = Join-Path $toolDir "node_modules\playwright\index.mjs"
if (-not (Test-Path $module)) {
  New-Item -ItemType Directory -Path $toolDir -Force | Out-Null
  npm.cmd install --prefix $toolDir --no-save --package-lock=false playwright@1.51.1
  CheckExit
}
node (Join-Path $toolDir "node_modules\playwright\cli.js") install chromium
CheckExit
$env:STAGING_PLAYWRIGHT_MODULE = $module
Write-Host "Abriendo Chromium visible. Solo datos ficticios y localhost."
node scripts/run-staging-browser.mjs --visible
CheckExit
