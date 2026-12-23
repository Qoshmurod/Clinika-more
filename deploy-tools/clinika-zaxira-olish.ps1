# Copies the encrypted database backups from the server to this Windows computer.
#   .\clinika-zaxira-olish.ps1                      copy now
#   .\clinika-zaxira-olish.ps1 -Install             copy now and every day at 10:00 (runs later if the PC was off)
# Needs: ssh login to the server without a password question (alias `clinika` in %USERPROFILE%\.ssh\config).
# -RemoteDir  folder of the app on the server, e.g. /opt/clinika
# The files are encrypted: opening them needs BACKUP_PASSPHRASE (docs/deployment.md 3.3).
param(
  [Parameter(Mandatory = $true)][string]$RemoteDir,
  [string]$Server = "clinika",
  [string]$To = "$env:USERPROFILE\ClinikaZaxira",
  [int]$KeepDays = 60,
  [switch]$Install
)
$ErrorActionPreference = "Stop"
if ($RemoteDir -notmatch '^[A-Za-z0-9_./-]+$') { Write-Host "STOP: RemoteDir looks wrong"; exit 1 }
if ($Server -notmatch '^[A-Za-z0-9_.@-]+$' -or $Server.StartsWith("-")) { Write-Host "STOP: Server looks wrong"; exit 1 }
$src = "$RemoteDir/deploy/backups-offsite"
New-Item -ItemType Directory -Force -Path $To | Out-Null

$names = ssh -o BatchMode=yes -o ConnectTimeout=20 $Server "ls -1 $src"
if ($LASTEXITCODE -ne 0) { Write-Host "STOP: cannot read $src on $Server"; exit 1 }
$names = @($names | Where-Object { $_ -match '^clinika-[0-9]{8}-[0-9]{6}\.tar\.gpg$' })
if ($names.Count -eq 0) { Write-Host "STOP: no backups on the server (sudo bash deploy/backup.sh run)"; exit 1 }

foreach ($n in $names) {
  $file = Join-Path $To $n
  if (Test-Path $file) { continue }
  scp -q -o BatchMode=yes "${Server}:$src/$n" "$file.part"
  if ($LASTEXITCODE -ne 0) { Write-Host "STOP: copy failed: $n"; exit 1 }
  $sum = ((ssh -o BatchMode=yes $Server "sha256sum $src/$n") -split ' ')[0]
  if ((Get-FileHash "$file.part" -Algorithm SHA256).Hash -ne $sum) { Remove-Item "$file.part"; Write-Host "STOP: damaged copy: $n"; exit 1 }
  Move-Item "$file.part" $file
  Write-Host "Copied: $file"
}
# Tells the monitor on the server that a copy exists elsewhere (it warns after 3 days without one).
ssh -o BatchMode=yes $Server "touch $src/last-pull"
if ($LASTEXITCODE -ne 0) { Write-Host "Warning: could not mark the copy on the server" }

# Old copies are deleted only when newer ones exist here; the newest 5 always stay.
Get-ChildItem $To -Filter "clinika-*.tar.gpg" | Sort-Object Name -Descending | Select-Object -Skip 5 |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } | Remove-Item
Write-Host "OK: $((Get-ChildItem $To -Filter 'clinika-*.tar.gpg').Count) backups in $To"

if ($Install) {
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -RemoteDir $RemoteDir -Server $Server -To `"$To`" -KeepDays $KeepDays"
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg
  $trigger = New-ScheduledTaskTrigger -Daily -At 10:00
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries
  Register-ScheduledTask -TaskName "Clinika zaxira" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Host "Scheduled: every day at 10:00 (Task Scheduler, 'Clinika zaxira')"
}
