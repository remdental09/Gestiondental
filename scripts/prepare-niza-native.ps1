# Windows 11, desde la raíz. No se incluyen binarios de terceros en Git.
param([string]$Zip, [string]$Runtime)
$ErrorActionPreference = 'Stop'
$work = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid()))
if (!$Zip) {
  $Zip = Join-Path $work 'es.zip'
  curl.exe -fLSs https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip -o $Zip
}
if (!$Runtime) {
  $Runtime = Join-Path $work 'vosk.js'
  curl.exe -fLSs https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js -o $Runtime
}
if ((Get-FileHash $Zip).Hash -ne '09B239888F633EF2F0B4E09736E3D9936ACFD810BC65D53FAD45261762C6511F' -or
    (Get-FileHash $Runtime).Hash -ne '29504515526E974F4CB053CF08811C4DE5FB2A74007C0A5A957DB50EAA8D5D0C') { throw 'Paquete no verificado' }
$assets = New-Item -ItemType Directory -Force public/niza-local
tar.exe -xf $Zip -C $work
if ($LASTEXITCODE) { throw 'Error al extraer modelo' }
tar.exe -czf "$assets/es-042.tar.gz" -C $work vosk-model-small-es-0.42
if ($LASTEXITCODE) { throw 'Error al preparar modelo' }
Copy-Item -LiteralPath $Runtime -Destination "$assets/vosk.js"
