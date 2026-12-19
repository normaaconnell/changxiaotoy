param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$folder = [Environment]::GetFolderPath('Startup')
$path = Join-Path $folder 'ChangxiaoVoiceKiosk.lnk'
$target = Join-Path $PSScriptRoot 'start-kiosk.cmd'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
if ((Test-Path -LiteralPath $path) -and $link.TargetPath -ne $target) {
  throw "Shortcut already exists for another installation."
}
if ($Remove) {
  if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
} else {
  $link.TargetPath = $target
  $link.WorkingDirectory = $PSScriptRoot
  $link.WindowStyle = 7
  $link.Save()
}
