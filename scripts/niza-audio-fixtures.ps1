# Fixtures sintéticos. Sólo se guardan las frases de prueba.
param([switch]$Dental)
$ErrorActionPreference='Stop'
$folder=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
$voice=New-Object -ComObject SAPI.SpVoice
$spanish=$voice.GetVoices() | Where-Object {$_.GetAttribute("Language") -match '0?[cC]0[aA]|40[aA]|[0-9a-f]+0[aA]$'} | Select-Object -First 1
if(!$spanish){throw 'Instala una voz de escritorio SAPI en español'}
$voice.Voice=$spanish
$i=0
$commands=if($Dental){
  'abre el odontograma de Ana Pérez','ingresa al periodontograma','entra a endodoncia','abre ortodoncia','abre implantología','abre imagenología','ingresa al odontograma','muestra los números','señala el botón odontograma','señala el número uno','abre la pestaña de pagos'
}else{
  'baja','sube','sigue bajando','detente','amplía','reduce','mueve el cursor hacia la derecha','haz clic','abre la agenda','vuelve atrás','necesito hablar contigo','anda inicio','anda presupuesto','anda a la agenda','revisa la ficha de Ana Pérez','revisa el paciente Carlos Soto','abre la agenda de Marta Silva','revisa','abre la agenda de mañana','abre la agenda de Luis Rodríguez'
}
foreach($command in $commands){
  $stream=New-Object -ComObject SAPI.SpFileStream
  $stream.Open("$folder\$i.wav",3,$false)
  $voice.AudioOutputStream=$stream
  $activation=if($i -ge 11){"Nisa"}else{"Niza"}
  [void]$voice.Speak("$activation, $command")
  $stream.Close()
  $i++
}
$folder.FullName
