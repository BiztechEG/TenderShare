# Shared by the task scripts, which dot-source it (FIX-15): the settings they read the way the program does, and the
# step that stops the program. Defines functions only; running it alone does nothing.

$TenderShareRoot = Split-Path -Parent $PSScriptRoot

# A setting as the program sees it: Windows' environment first, as Node's .env loading keeps it, then the last line
# for it in .env (quotes, `export` and a comment allowed); trimmed, as src/config.ts reads it. $null when unset or empty.
function Get-TenderShareSetting([string]$Name) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    if ($value -and $value.Trim()) { return $value.Trim() }
    $envFile = Join-Path $TenderShareRoot '.env'
    if (-not (Test-Path $envFile)) { return $null }
    $line = Select-String -Path $envFile -Pattern "^\s*(export\s+)?$Name\s*=" | Select-Object -Last 1
    if (-not $line) { return $null }
    $value = $line.Line -replace "^\s*(export\s+)?$Name\s*=\s*", '' -replace '\s+#.*$', ''
    $value = $value.Trim().Trim('"', "'").Trim()
    if ($value) { return $value }
    return $null
}

# The board's port: BOARD_PORT, 4300 when unset; $null for a value the program would refuse. src/config.ts takes
# Number(text) when it is a whole number from 1024 to 65535, so `004300`, `4300.0` and `4.3e3` pass too (RV77-04);
# JavaScript's 0x, 0o and 0b forms are read here as well.
function Get-TenderSharePort {
    $text = Get-TenderShareSetting 'BOARD_PORT'
    if (-not $text) { return 4300 }
    $number = 0.0
    if ($text -match '^0([xob])([0-9a-f]+)$') {
        $base = @{ x = 16; o = 8; b = 2 }[$Matches[1].ToLowerInvariant()]
        try { $number = [double][Convert]::ToInt64($Matches[2], $base) } catch { return $null }
    } elseif (-not [double]::TryParse($text, [Globalization.NumberStyles]::Float,
            [Globalization.CultureInfo]::InvariantCulture, [ref]$number)) {
        return $null
    }
    if ($number -ne [Math]::Floor($number) -or $number -lt 1024 -or $number -gt 65535) { return $null }
    return [int]$number
}

# Today's log file, as src/log.ts names it in <DATA_DIR>/logs; $null when DATA_DIR is not a path Windows takes.
function Get-TenderShareLogFile {
    $dataDir = Get-TenderShareSetting 'DATA_DIR'
    if (-not $dataDir) { $dataDir = 'data' }
    try {
        $dataDir = [IO.Path]::GetFullPath([IO.Path]::Combine($TenderShareRoot, $dataDir))
        return Join-Path $dataDir ('logs\tendershare-{0}.log' -f (Get-Date -Format 'yyyy-MM-dd'))
    } catch {
        return $null
    }
}

# The node processes whose script, the first argument after node, is this folder's src\main.ts, as the task starts it.
# A copy from another folder (a worktree), `npm start` (a relative path), node with options, or another tool that only
# names the file further on are left alone (RV77-03).
function Get-TenderShareProcess {
    $main = Join-Path $TenderShareRoot 'src\main.ts'
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
        $_.CommandLine -match '^\s*(?:"[^"]*"|\S+)\s+(?:"([^"]*)"|(\S+))' -and
            [string]::Equals("$($Matches[1])$($Matches[2])", $main, [StringComparison]::OrdinalIgnoreCase)
    }
}

# Stops the task and the program, and returns the IDs of the node processes it stopped. The task is left disabled:
# otherwise its 5-minute repeat can start a new copy while the old one is being stopped. Stopping the task ends conhost
# but not the node process it started (ENV-01, FIX-15), so that is stopped too, and waited for so its port is free.
# A process still there after that (no right to stop it, or it hangs) is an error, never counted as stopped (RV77-02).
function Stop-TenderShare([string]$TaskName) {
    Disable-ScheduledTask -TaskName $TaskName | Out-Null
    Stop-ScheduledTask -TaskName $TaskName
    $stopped = @()
    foreach ($process in @(Get-TenderShareProcess)) {
        $id = [int]$process.ProcessId
        $node = Get-Process -Id $id -ErrorAction SilentlyContinue
        if (-not $node) { continue }
        $failure = $null
        Stop-Process -InputObject $node -Force -ErrorAction SilentlyContinue -ErrorVariable failure
        # Its exit, not its absence from the process list: an exited process stays listed while another process
        # still holds a handle to it.
        $exited = $false
        try { $exited = $node.WaitForExit(15000) } catch { }
        if (-not $exited) {
            $reason = 'it did not exit within 15 seconds'
            if ($failure) { $reason = $failure[0].Exception.Message }
            throw "The program's process $id could not be stopped: $reason"
        }
        $stopped += $id
    }
    return $stopped
}
