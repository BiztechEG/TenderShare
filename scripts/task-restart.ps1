# Restarts TenderShare, for instance after a change in .env (FIX-15): stops its task and the node process the task
# started (ending the task in Task Scheduler alone leaves that process running with the old settings), starts the task
# again, and says it runs only when /health answers from a new process listening on the board's port.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\task-restart.ps1 [-TaskName TenderShare] [-TimeoutSeconds 90]
param(
    [string]$TaskName = 'TenderShare',
    [int]$TimeoutSeconds = 90
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

function Exit-Failed([string]$Message, [string[]]$LogLines) {
    [Console]::Error.WriteLine("Restart failed: $Message")
    if ($LogLines) {
        [Console]::Error.WriteLine("The program's log since the start:")
        $LogLines | ForEach-Object { [Console]::Error.WriteLine("  $_") }
    }
    exit 1
}

# The log lines written since $Offset lines of today's file ($Offset is for the file named at the start: a new day
# starts a new file, read from its first line). Only for showing: a log that cannot be read gives no lines (RV77-01).
function Get-NewLogLines([string]$File, [int]$Offset) {
    try {
        $now = Get-TenderShareLogFile
        if (-not $now -or -not (Test-Path $now)) { return @() }
        if ($now -ne $File) { $Offset = 0 }
        return @(Get-Content -Path $now -Encoding UTF8 | Select-Object -Skip $Offset)
    } catch {
        return @()
    }
}

function Get-Listener([int]$Port) {
    $owners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
    if ($owners.Count -eq 0) { return $null }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($owners[0])"
    if ($process) { return $process }
    return [pscustomobject]@{ ProcessId = $owners[0]; CommandLine = '(ended)' }
}

if ($null -eq (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) {
    Exit-Failed "no task named '$TaskName'. Install it: powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 -StartNow"
}
# Checked before anything is stopped, so a bad value leaves the running copy as it is.
$port = Get-TenderSharePort
if ($null -eq $port) {
    Exit-Failed "BOARD_PORT is '$(Get-TenderShareSetting 'BOARD_PORT')', not a whole number from 1024 to 65535: the program would refuse it. Fix it in .env, then run this again. Nothing was stopped."
}

# Where the log stands before the stop, so the lines shown are the new copy's.
$logFile = Get-TenderShareLogFile
$logOffset = (Get-NewLogLines -File $logFile -Offset 0).Count

# From here the task is disabled until it is enabled again: any failure enables it before saying so (RV77-01).
try {
    $stopped = @(Stop-TenderShare -TaskName $TaskName)
} catch {
    $message = $_.Exception.Message
    try { Enable-ScheduledTask -TaskName $TaskName | Out-Null; $task = 'enabled again' } catch { $task = 'left disabled' }
    $left = @(Get-TenderShareProcess | ForEach-Object { $_.ProcessId })
    $running = 'no copy of the program is running'
    if ($left.Count -gt 0) { $running = "the old program still runs (process $($left -join ', '))" }
    Exit-Failed "stopping failed: $message. The task is $task; $running."
}
if ($stopped.Count -gt 0) {
    Write-Host "Stopped '$TaskName' (process $($stopped -join ', '))."
} else {
    Write-Host "Stopped '$TaskName' (it was not running)."
}

try {
    Enable-ScheduledTask -TaskName $TaskName | Out-Null
    Start-ScheduledTask -TaskName $TaskName
} catch {
    $state = 'unknown'
    try { $state = (Get-ScheduledTask -TaskName $TaskName).State } catch { }
    Exit-Failed "starting the task failed: $($_.Exception.Message). The program is stopped; the task is $state. Run this again, or start '$TaskName' in Task Scheduler."
}
Write-Host "Started '$TaskName'; waiting for the board on http://127.0.0.1:$port/health ..."

# Running means: the process listening on the port is a node running this folder's src\main.ts, not one of the
# stopped ones, and /health answers ok. The wait ends early when the task stops: the program exited at start.
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$seen = 'nothing listening on the port yet'
$startedAt = Get-Date
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    $ours = @(Get-TenderShareProcess | Where-Object { $stopped -notcontains [int]$_.ProcessId })
    $listener = Get-Listener -Port $port
    if ($null -ne $listener) {
        if ($ours.ProcessId -contains $listener.ProcessId) {
            try {
                $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 5
                if ($health.status -eq 'ok') {
                    Write-Host "TenderShare $($health.version) runs: process $($listener.ProcessId), board on http://127.0.0.1:$port/."
                    $lines = Get-NewLogLines -File $logFile -Offset $logOffset
                    if ($lines) {
                        Write-Host "The program's log since the start:"
                        $lines | ForEach-Object { Write-Host "  $_" }
                    }
                    exit 0
                }
                $seen = "process $($listener.ProcessId) listens, but /health answered status '$($health.status)'"
            } catch {
                $seen = "process $($listener.ProcessId) listens, but /health did not answer: $($_.Exception.Message)"
            }
        } else {
            $seen = "port $port is held by another process: $($listener.ProcessId) ($($listener.CommandLine))"
        }
    }
    $state = (Get-ScheduledTask -TaskName $TaskName).State
    if ($ours.Count -eq 0 -and $state -ne 'Running' -and ((Get-Date) - $startedAt).TotalSeconds -ge 6) {
        Exit-Failed "the program exited at start (task '$TaskName' is $state); $seen." (Get-NewLogLines -File $logFile -Offset $logOffset)
    }
}
Exit-Failed "no new process answered within $TimeoutSeconds seconds; $seen." (Get-NewLogLines -File $logFile -Offset $logOffset)
