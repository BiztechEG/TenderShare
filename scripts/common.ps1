# Shared by the task scripts, which dot-source it (FIX-15): the settings they read the way the program does, and the
# step that stops the program. Defines functions only; running it alone does nothing.

$TenderShareRoot = Split-Path -Parent $PSScriptRoot

# A setting as the program sees it: Windows' environment first, as Node's .env loading keeps it, then the last line
# for it in .env (quotes, `export` and a comment allowed). $null when unset or empty.
function Get-TenderShareSetting([string]$Name) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    if ($value) { return $value }
    $envFile = Join-Path $TenderShareRoot '.env'
    if (-not (Test-Path $envFile)) { return $null }
    $line = Select-String -Path $envFile -Pattern "^\s*(export\s+)?$Name\s*=" | Select-Object -Last 1
    if (-not $line) { return $null }
    $value = $line.Line -replace "^\s*(export\s+)?$Name\s*=\s*", '' -replace '\s+#.*$', ''
    $value = $value.Trim().Trim('"', "'")
    if ($value) { return $value }
    return $null
}

# The board's port: BOARD_PORT, 4300 when unset; $null for a value the program would refuse (RV54-01 to RV54-03).
function Get-TenderSharePort {
    $text = Get-TenderShareSetting 'BOARD_PORT'
    if (-not $text) { return 4300 }
    if ($text -match '^\d{4,5}$' -and [int]$text -ge 1024 -and [int]$text -le 65535) { return [int]$text }
    return $null
}

# Today's log file, as src/log.ts names it in <DATA_DIR>/logs.
function Get-TenderShareLogFile {
    $dataDir = Get-TenderShareSetting 'DATA_DIR'
    if (-not $dataDir) { $dataDir = 'data' }
    $dataDir = [IO.Path]::GetFullPath([IO.Path]::Combine($TenderShareRoot, $dataDir))
    return Join-Path $dataDir ('logs\tendershare-{0}.log' -f (Get-Date -Format 'yyyy-MM-dd'))
}

# The node processes running this folder's src\main.ts. Matching the full path leaves out a copy from another folder
# (a worktree) and `npm start`, whose command line has a relative path.
function Get-TenderShareProcess {
    $main = Join-Path $TenderShareRoot 'src\main.ts'
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($main, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
}

# Stops the task and the program, and returns the IDs of the node processes it stopped. The task is left disabled:
# otherwise its 5-minute repeat can start a new copy while the old one is being stopped. Stopping the task ends conhost
# but not the node process it started (ENV-01, FIX-15), so that is stopped too, and waited for so its port is free.
function Stop-TenderShare([string]$TaskName) {
    Disable-ScheduledTask -TaskName $TaskName | Out-Null
    Stop-ScheduledTask -TaskName $TaskName
    $stopped = @()
    foreach ($process in @(Get-TenderShareProcess)) {
        Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
        Wait-Process -Id $process.ProcessId -Timeout 15 -ErrorAction SilentlyContinue
        $stopped += [int]$process.ProcessId
    }
    return $stopped
}
