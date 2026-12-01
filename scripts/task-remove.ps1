# Stops TenderShare and removes its logon task (ADR-009) and its desktop icon (APR-09).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\task-remove.ps1 [-TaskName TenderShare]
param([string]$TaskName = 'TenderShare')
$ErrorActionPreference = 'Stop'

$shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) "$TaskName.url"
if (Test-Path $shortcut) {
    Remove-Item -Path $shortcut
    Write-Host "Removed the desktop icon '$TaskName'."
}
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($null -eq $task) {
    Write-Host "No task named '$TaskName'."
    exit 0
}
# Disable first: otherwise the 5-minute repeat can start a new copy while the old one is being stopped.
Disable-ScheduledTask -TaskName $TaskName | Out-Null
Stop-ScheduledTask -TaskName $TaskName
# Stopping the task ends conhost but not the node process it started, so stop that too.
$main = Join-Path (Split-Path -Parent $PSScriptRoot) 'src\main.ts'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -like "*$main*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "Stopped and removed '$TaskName'."
