# Stops TenderShare and removes its logon task (ADR-009) and its desktop icon (APR-09).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\task-remove.ps1 [-TaskName TenderShare]
param([string]$TaskName = 'TenderShare')
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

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
Stop-TenderShare -TaskName $TaskName | Out-Null
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "Stopped and removed '$TaskName'."
