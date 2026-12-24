param([Parameter(Mandatory)][version]$Version)
$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath 'dist-windows/SpeakDent.exe'
if ($file.Length -le 0 -or $file.Length -gt 160MB) { throw 'Tamaño de actualización inesperado' }
if ($file.VersionInfo.FileVersionRaw -ne $Version) { throw 'La versión no coincide con el ejecutable' }
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash
$target = New-Item -ItemType Directory -Path "windows-feed/$hash" -Force
$inputFile = $file.OpenRead()
try {
    $buffer = [byte[]]::new(16MB)
    $index = 0
    while ($inputFile.Position -lt $inputFile.Length) {
        $count = [int][Math]::Min($buffer.Length, $inputFile.Length - $inputFile.Position)
        $inputFile.ReadExactly($buffer, 0, $count)
        $part = [IO.File]::Create((Join-Path $target.FullName "$index.bin"))
        try { $part.Write($buffer, 0, $count) } finally { $part.Dispose() }
        $index++
    }
} finally { $inputFile.Dispose() }
@{Version=$Version.ToString(); Bytes=$file.Length; Sha256=$hash} |
    ConvertTo-Json -Compress | Set-Content -Encoding utf8NoBOM -LiteralPath windows-feed/latest.json
