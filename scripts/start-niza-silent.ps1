# Sesión interactiva. La clave solo viaja por la entrada estándar del proceso hijo.
param([switch]$Paralela)
$port=if($Paralela){41828}else{41826}
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root = Split-Path $PSScriptRoot -Parent
$nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$session = @{ child=$null; ready=$null }
$form = [System.Windows.Forms.Form]::new()
$form.Text = "SpeakDent · Niza Native · Continuidad $port"
$form.ClientSize = [System.Drawing.Size]::new(496,385)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.Font = [System.Drawing.Font]::new("Segoe UI",10)
function Add-NizaLabel([string]$text,[int]$top,[int]$height) {
  $label = [System.Windows.Forms.Label]::new()
  $label.Text=$text
  $label.SetBounds(20,$top,456,$height)
  $form.Controls.Add($label)
  return $label
}
$title=Add-NizaLabel "Niza silenciosa  ·  GPT Live bloqueado" 16 31
$title.Font=[System.Drawing.Font]::new("Segoe UI",12,[System.Drawing.FontStyle]::Bold)
$description=Add-NizaLabel "Clave de la API de OpenAI para datos ficticios. La API cobra por uso. La clave no se guarda. Cerrar esta ventana finaliza la sesión." 54 56
$box=[System.Windows.Forms.TextBox]::new()
$box.UseSystemPasswordChar=$true
$box.MaxLength=515
$box.SetBounds(20,114,452,33)
$form.Controls.Add($box)
$state=Add-NizaLabel "Pega la clave aquí, nunca en el chat." 151 56
$usage=Add-NizaLabel "Hasta 40 llamadas y 120 s de audio por sesión. Cada orden con IA puede usar hasta tres llamadas. Se cuentan también los intentos fallidos." 211 96
$go=[System.Windows.Forms.Button]::new()
$go.Text="Iniciar sesión"
$go.SetBounds(20,319,200,42)
$form.Controls.Add($go)
$exitButton=[System.Windows.Forms.Button]::new()
$exitButton.Text="Cerrar"
$exitButton.SetBounds(272,319,200,42)
$form.Controls.Add($exitButton)
$form.AcceptButton=$go
$form.CancelButton=$exitButton
$timer=[System.Windows.Forms.Timer]::new()
$timer.Interval=400
function Stop-NizaChild {
  if($null -ne $session.child){
    $child=$session.child
    $session.child=$null
    if(!$child.HasExited){
      $child.StandardInput.Close()
      if(!$child.WaitForExit(1500)){$child.Kill()}
    }
    $child.Dispose()
  }
}
$exitButton.Add_Click({$form.Close()})
$form.Add_FormClosing({$timer.Stop();$box.Clear();Stop-NizaChild})
$go.Add_Click({
  if($box.Text.Trim() -cnotmatch '^sk-[a-zA-Z0-9_-]{20,512}$'){
    $state.Text="Revisa el formato de la clave de la API de OpenAI."
    return
  }
  $go.Enabled=$false
  $state.Text="Iniciando el ensayo en este equipo…"
  try {
    $info=[System.Diagnostics.ProcessStartInfo]::new()
    $info.FileName=$nodePath
    $info.WorkingDirectory=$root
    $info.Arguments="scripts/niza-trial.cjs --silent-session"
    $info.UseShellExecute=$false
    if($Paralela){
      $info.Arguments+=" --parallel-trial"
    }
    $info.CreateNoWindow=$true
    $info.RedirectStandardInput=$true
    $info.RedirectStandardOutput=$true
    $session.child=[System.Diagnostics.Process]::Start($info)
    $session.child.StandardInput.WriteLine($box.Text.Trim())
    $session.child.StandardInput.Flush()
    $box.Clear()
    $box.Enabled=$false
    $session.ready=$session.child.StandardOutput.ReadLineAsync()
    $timer.Start()
  } catch {
    $box.Clear()
    Stop-NizaChild
    $state.Text="No se pudo iniciar el ensayo local. Revisa Node y el puerto $port."
    $go.Enabled=$true
    $box.Enabled=$true
  }
})
$timer.Add_Tick({
  if($session.child.HasExited){
    $timer.Stop()
    Stop-NizaChild
    $state.Text="Sesión finalizada. Si no se abrió, revisa el puerto $port."
    $go.Enabled=$true
    $box.Enabled=$true
  }elseif($session.ready -and $session.ready.IsCompleted){
    $line=$session.ready.Result
    $session.ready=$null
    if($null -eq $line){return}
    $session.ready=$session.child.StandardOutput.ReadLineAsync()
    if($line -eq "http://127.0.0.1:$port"){
      $state.Text="Sesión local abierta en http://127.0.0.1:$port/. Deja esta ventana abierta. La API se comprobará al enviar una orden."
      $exitButton.Text="Finalizar sesión"
      $go.Text="Sesión iniciada"
    }elseif($line.StartsWith("{")){
      try{
        $u=ConvertFrom-Json -InputObject $line
        $usage.Text=@(
          ("Llamadas {0}/{1} · Transcribe {2} · audio {3:N1}/{4} s" -f $u.calls,$u.maxCalls,$u.audioCalls,$u.audioSeconds,$u.maxAudioSeconds)
          ("Luna {0} · {1} tokens de entrada · {2} de salida" -f $u.luna.calls,$u.luna.inputTokens,$u.luna.outputTokens)
          ("Terra {0} · {1} tokens de entrada · {2} de salida" -f $u.terra.calls,$u.terra.inputTokens,$u.terra.outputTokens)
          ("Intentos sin datos de tokens {0}" -f ($u.luna.missing+$u.terra.missing))
        ) -join [Environment]::NewLine
      }catch{
        $usage.Text="No se pudo leer el consumo. Los límites siguen activos."
      }
    }
  }
})
$form.Add_Shown({$form.Activate();$box.Focus()})
try{[void]$form.ShowDialog()}finally{$timer.Dispose();$form.Dispose();Stop-NizaChild}
