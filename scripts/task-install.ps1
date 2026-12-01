# Registers TenderShare to start hidden when the current user logs in, and start again within 5 minutes if it stops (ADR-009),
# and puts an icon on the desktop that opens the board (APR-09).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 [-TaskName TenderShare] [-StartNow]
param(
    [string]$TaskName = 'TenderShare',
    [switch]$StartNow
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
$user = "$env:USERDOMAIN\$env:USERNAME"

# conhost --headless runs the console program without a window, in the user's desktop session,
# so the browser publishers can use the saved LinkedIn and WhatsApp sessions.
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" `
    -Argument "--headless `"$node`" `"$root\src\main.ts`"" -WorkingDirectory $root
# Task Scheduler's restart setting covers only a failed start, not a program that exits later. So besides the
# logon trigger, a second trigger repeats every 5 minutes with no end: while the program runs, IgnoreNew skips
# the repeat; if it stopped, the repeat starts it again.
$triggers = @(
    (New-ScheduledTaskTrigger -AtLogOn -User $user),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5))
)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Principal $principal `
    -Description 'TenderShare: prepares tender posts, waits for approval, publishes the approved ones.' -Force | Out-Null
Write-Host "Registered task '$TaskName' for $user (starts at logon)."

# The desktop icon opens the board in the default browser, on BOARD_PORT from .env (4300 when unset), with the
# company's mark as its icon (APR-09). UTF-16 keeps a folder name in any language readable to Windows.
$port = 4300
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) {
    $line = Select-String -Path $envFile -Pattern '^\s*BOARD_PORT\s*=\s*(\d+)\s*$' | Select-Object -Last 1
    if ($line) { $port = [int]$line.Matches[0].Groups[1].Value }
}
$shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) "$TaskName.url"
Set-Content -Path $shortcut -Encoding Unicode -Value @(
    '[InternetShortcut]',
    "URL=http://127.0.0.1:$port/",
    "IconFile=$root\assets\brand\icon.ico",
    'IconIndex=0'
)
Write-Host "Put '$TaskName' on the desktop: it opens the board on http://127.0.0.1:$port/."

if ($StartNow) {
    Start-ScheduledTask -TaskName $TaskName
    Write-Host "Started '$TaskName'."
}
