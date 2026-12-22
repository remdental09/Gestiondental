# Sesión interactiva. La clave solo viaja por la entrada estándar del proceso hijo.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root = Split-Path $PSScriptRoot -Parent
$nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$session = @{ child=$null; ready=$null }
$form = [System.Windows.Forms.Form]::new()
$form.Text = "SpeakDent · Sesión de Niza Native"
$form.ClientSize = [System.Drawing.Size]::new(496,285)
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
$go=[System.Windows.Forms.Button]::new()
$go.Text="Iniciar sesión"
$go.SetBounds(20,219,200,42)
$form.Controls.Add($go)
$exitButton=[System.Windows.Forms.Button]::new()
$exitButton.Text="Cerrar"
$exitButton.SetBounds(272,219,200,42)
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
    $state.Text="No se pudo iniciar el ensayo local. Revisa Node y el puerto 41826."
    $go.Enabled=$true
    $box.Enabled=$true
  }
})
$timer.Add_Tick({
  if($session.child.HasExited){
    $timer.Stop()
    Stop-NizaChild
    $state.Text="Sesión finalizada. Si no se abrió, revisa el puerto 41826."
    $go.Enabled=$true
    $box.Enabled=$true
  }elseif($session.ready -and $session.ready.IsCompleted){
    $address=$session.ready.Result
    $session.ready=$null
    if($address -eq "http://127.0.0.1:41826"){
      $state.Text="Sesión local abierta en http://127.0.0.1:41826/. Deja esta ventana abierta. La API se comprobará al enviar una orden."
      $exitButton.Text="Finalizar sesión"
      $go.Text="Sesión iniciada"
    }
  }
})
$form.Add_Shown({$form.Activate();$box.Focus()})
try{[void]$form.ShowDialog()}finally{$timer.Dispose();$form.Dispose();Stop-NizaChild}
