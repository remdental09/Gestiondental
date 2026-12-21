# Fixtures sintéticos. Sólo se guardan las once frases de prueba.
$ErrorActionPreference='Stop'
$folder=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
$voice=New-Object -ComObject SAPI.SpVoice
$spanish=$voice.GetVoices() | Where-Object {$_.GetAttribute("Language") -match '0?[cC]0[aA]|40[aA]|[0-9a-f]+0[aA]$'} | Select-Object -First 1
if(!$spanish){throw 'Instala una voz de escritorio SAPI en español'}
$voice.Voice=$spanish
$i=0
foreach($command in 'baja','sube','sigue bajando','detente','amplía','reduce','mueve el cursor hacia la derecha','haz clic','abre la agenda','vuelve atrás','necesito hablar contigo'){
  $stream=New-Object -ComObject SAPI.SpFileStream
  $stream.Open("$folder\$i.wav",3,$false)
  $voice.AudioOutputStream=$stream
  [void]$voice.Speak("Niza, $command")
  $stream.Close()
  $i++
}
$folder.FullName
