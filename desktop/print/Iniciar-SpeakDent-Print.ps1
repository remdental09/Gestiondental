$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw 'Instala Node.js LTS desde nodejs.org y abre de nuevo la consola.' }
$paths = @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'SumatraPDF\SumatraPDF.exe' }
$sumatra = $paths | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $sumatra) { throw 'Instala SumatraPDF desde su sitio oficial.' }
$printers = @(Get-CimInstance Win32_Printer | Where-Object { $_.Name -and $_.Name -notmatch 'pdf|xps|onenote|fax|^-' } | Sort-Object Name)
if ($printers.Count -eq 0) { throw 'No se detectaron impresoras fisicas.' }
Write-Host 'Autoriza solo las impresoras de tu consulta:'
for ($i=0; $i -lt $printers.Count; $i++) { Write-Host ("{0}. {1}" -f ($i+1),$printers[$i].Name) }
$selected = @( (Read-Host 'Numeros separados por comas') -split ',' | ForEach-Object { $n=0; if (-not [int]::TryParse($_.Trim(),[ref]$n) -or $n -lt 1 -or $n -gt $printers.Count) { throw 'Seleccion invalida.' }; $printers[$n-1].Name } | Select-Object -Unique )
if ($selected.Count -eq 0) { throw 'No autorizaste impresoras.' }
& $node.Source (Join-Path $PSScriptRoot 'windows.mjs') $sumatra @selected
if ($LASTEXITCODE -ne 0) { throw 'SpeakDent Print se detuvo con error.' }
