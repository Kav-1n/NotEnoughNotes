<#
.SYNOPSIS
  Machine-wide CI queue for NotEnoughNotes: at most two full CI or multi-project E2E runs at once.

.DESCRIPTION
  User rule (2026-12-07): at most two full CI/E2E runs at the same time across all workers; queue the rest.

  ci-slot.ps1 waits for one of two slots, runs -Command in -Root with E2E_WORKERS=2 and E2E_PORT=-Port, copies all
  output to a UTF-8 log, frees the slot and exits with the command's exit code.

  A slot is an exclusive handle on %LOCALAPPDATA%\NotEnoughNotes\ci-slots\slot-<n>.lock. Windows closes the handle
  when this process ends, even when it crashes or is killed, so a dead run never blocks the queue. A waiter first
  takes queue.lock, so the waiter holding it gets the next free slot and a run that just finished cannot jump ahead.

  Use it for every `npm run ci`, `npm run e2e` and any Playwright run over more than one project. Single-project
  Playwright runs of a few specs (at most 2 workers), vitest, tsc, eslint and prettier do not need a slot.

.PARAMETER Port
  The task's E2E port, from its spec. Required unless -Status is given.

.PARAMETER Root
  Worktree root; defaults to the current directory. Must contain package.json and scripts\env.ps1.

.PARAMETER Command
  Command to run in the worktree through cmd.exe; defaults to 'npm run ci'. Avoid embedded double quotes.

.PARAMETER Log
  Log file; defaults to %LOCALAPPDATA%\NotEnoughNotes\ci-logs\<worktree>-<yyyyMMdd-HHmmss>.log.

.PARAMETER Status
  Print the slot holders and the waiters, then exit.

.EXAMPLE
  powershell -NoProfile -NonInteractive -File C:\Users\kav1n\orca\workspaces\NotEnoughNotes\chinook\scripts\ci-slot.ps1 -Port 5870

.EXAMPLE
  powershell -NoProfile -NonInteractive -File C:\Users\kav1n\orca\workspaces\NotEnoughNotes\chinook\scripts\ci-slot.ps1 -Port 5870 -Command 'npm run ci -- --from e2e'

.EXAMPLE
  powershell -NoProfile -NonInteractive -File C:\Users\kav1n\orca\workspaces\NotEnoughNotes\chinook\scripts\ci-slot.ps1 -Status
#>
[CmdletBinding()]
param(
    [int]$Port = 0,
    [string]$Root = (Get-Location).Path,
    [string]$Command = 'npm run ci',
    [string]$Log = '',
    [switch]$Status
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$SlotCount = 2 # User rule: at most two full CI/E2E runs machine-wide. Do not raise.
$PollSeconds = 15
$NoticeEverySeconds = 300
$stateDir = Join-Path $env:LOCALAPPDATA 'NotEnoughNotes\ci-slots'
$logDir = Join-Path $env:LOCALAPPDATA 'NotEnoughNotes\ci-logs'
[void](New-Item -ItemType Directory -Force -Path $stateDir)

# Returns an exclusive FileStream on $Path, or $null when another process holds it.
function Open-Exclusive {
    param([string]$Path)
    try {
        return [System.IO.File]::Open($Path, [System.IO.FileMode]::OpenOrCreate,
            [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    } catch {
        $inner = $_.Exception
        while ($null -ne $inner.InnerException) { $inner = $inner.InnerException }
        if ($inner -is [System.IO.IOException]) { return $null }
        throw
    }
}

function Format-Age {
    param([datetime]$Since)
    $span = (Get-Date) - $Since
    return ('{0}m {1:00}s' -f [int][Math]::Floor($span.TotalMinutes), $span.Seconds)
}

function Read-Info {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try { return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}

function Format-Info {
    param($Info)
    if ($null -eq $Info) { return '(no details)' }
    try {
        $started = $Info.started
        if ($started -isnot [datetime]) {
            $started = [datetime]::Parse([string]$started, [System.Globalization.CultureInfo]::InvariantCulture,
                [System.Globalization.DateTimeStyles]::RoundtripKind)
        }
        return ('{0} @ {1}  port {2}  pid {3}  for {4}  {5}' -f $Info.worktree, $Info.head, $Info.port, $Info.pid,
            (Format-Age $started), $Info.command)
    } catch {
        return '(unreadable details)'
    }
}

# Live waiters other than this process; stale wait files from dead processes are removed.
function Get-Waiters {
    $live = @()
    foreach ($file in @(Get-ChildItem -LiteralPath $stateDir -Filter 'wait-*.json' -ErrorAction SilentlyContinue)) {
        $waiterPid = 0
        if (-not [int]::TryParse(($file.BaseName -replace '^wait-', ''), [ref]$waiterPid)) { continue }
        if ($waiterPid -eq $PID) { continue }
        if ($null -eq (Get-Process -Id $waiterPid -ErrorAction SilentlyContinue)) {
            Remove-Item -LiteralPath $file.FullName -ErrorAction SilentlyContinue
            continue
        }
        $live += , (Read-Info $file.FullName)
    }
    return , $live
}

if ($Status) {
    for ($i = 1; $i -le $SlotCount; $i++) {
        $probe = Open-Exclusive (Join-Path $stateDir "slot-$i.lock")
        if ($null -ne $probe) {
            $probe.Dispose()
            Write-Output "slot-${i}: free"
        } else {
            Write-Output ("slot-${i}: busy  " + (Format-Info (Read-Info (Join-Path $stateDir "slot-$i.json"))))
        }
    }
    $waiters = Get-Waiters
    if ($waiters.Count -eq 0) { Write-Output 'waiting: none' }
    foreach ($w in $waiters) { Write-Output ('waiting: ' + (Format-Info $w)) }
    exit 0
}

if ($Port -lt 1024 -or $Port -gt 65535) {
    [Console]::Error.WriteLine('ci-slot: pass -Port <your task E2E port> (1024-65535), or -Status.')
    exit 2
}
$rootFull = (Resolve-Path -LiteralPath $Root).Path
foreach ($required in @('package.json', 'scripts\env.ps1')) {
    if (-not (Test-Path -LiteralPath (Join-Path $rootFull $required))) {
        [Console]::Error.WriteLine("ci-slot: $rootFull has no $required; pass -Root <worktree root>.")
        exit 2
    }
}

$worktree = Split-Path -Leaf $rootFull
if (-not $Log) {
    [void](New-Item -ItemType Directory -Force -Path $logDir)
    $Log = Join-Path $logDir ('{0}-{1:yyyyMMdd-HHmmss}.log' -f $worktree, (Get-Date))
}
$head = '?'
$branch = '?'
$dirty = '?'
try {
    $head = [string](& git -C $rootFull rev-parse --short HEAD)
    $branch = [string](& git -C $rootFull rev-parse --abbrev-ref HEAD)
    $dirty = @(& git -C $rootFull status --porcelain).Count
} catch {
    Write-Output '[ci-slot] git details unavailable'
}

$info = [ordered]@{
    worktree = $worktree
    root     = $rootFull
    head     = $head
    branch   = $branch
    port     = $Port
    pid      = $PID
    command  = $Command
    log      = $Log
    started  = (Get-Date).ToString('o')
}

$turnstile = $null
$slot = $null
$slotNo = 0
$writer = $null
$exitCode = 1
$waitFile = Join-Path $stateDir "wait-$PID.json"
$queuedAt = Get-Date
try {
    $lastNotice = [datetime]::MinValue
    while ($null -eq $slot) {
        if ($null -eq $turnstile) { $turnstile = Open-Exclusive (Join-Path $stateDir 'queue.lock') }
        if ($null -ne $turnstile) {
            for ($i = 1; ($i -le $SlotCount) -and ($null -eq $slot); $i++) {
                $slot = Open-Exclusive (Join-Path $stateDir "slot-$i.lock")
                if ($null -ne $slot) { $slotNo = $i }
            }
        }
        if ($null -ne $slot) { break }
        if (-not (Test-Path -LiteralPath $waitFile)) {
            ($info | ConvertTo-Json -Compress) | Set-Content -LiteralPath $waitFile -Encoding UTF8
        }
        if (((Get-Date) - $lastNotice).TotalSeconds -ge $NoticeEverySeconds) {
            $busy = @()
            for ($i = 1; $i -le $SlotCount; $i++) {
                $busy += "slot-${i}: " + (Format-Info (Read-Info (Join-Path $stateDir "slot-$i.json")))
            }
            $ahead = if ($null -ne $turnstile) { 'next in line' } else { 'behind another waiter' }
            Write-Output ('[ci-slot] {0:HH:mm:ss} queued {1} ({2}; at most {3} CI runs machine-wide), retrying every {4} s' -f
                (Get-Date), (Format-Age $queuedAt), $ahead, $SlotCount, $PollSeconds)
            foreach ($line in $busy) { Write-Output "[ci-slot]   $line" }
            $lastNotice = Get-Date
        }
        Start-Sleep -Seconds $PollSeconds
    }
    $turnstile.Dispose()
    $turnstile = $null
    Remove-Item -LiteralPath $waitFile -ErrorAction SilentlyContinue

    $info.started = (Get-Date).ToString('o')
    ($info | ConvertTo-Json -Compress) | Set-Content -LiteralPath (Join-Path $stateDir "slot-$slotNo.json") -Encoding UTF8

    Set-Location -LiteralPath $rootFull
    . (Join-Path $rootFull 'scripts\env.ps1')
    $env:E2E_WORKERS = '2'
    $env:E2E_PORT = [string]$Port
    try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

    $writer = New-Object System.IO.StreamWriter($Log, $false, (New-Object System.Text.UTF8Encoding($false)))
    $writer.AutoFlush = $true
    $header = @(
        ('[ci-slot] {0:yyyy-MM-dd HH:mm:ss} slot {1} of {2}, queued {3}' -f (Get-Date), $slotNo, $SlotCount,
            (Format-Age $queuedAt)),
        ('[ci-slot] {0} @ {1} ({2}, {3} dirty)  E2E_PORT={4}  E2E_WORKERS=2' -f $rootFull, $head, $branch, $dirty,
            $Port),
        ('[ci-slot] command: {0}' -f $Command),
        ('[ci-slot] log: {0}' -f $Log)
    )
    foreach ($line in $header) {
        $writer.WriteLine($line)
        Write-Output $line
    }
    $runStart = Get-Date
    & cmd.exe /d /s /c "$Command 2>&1" | ForEach-Object {
        $writer.WriteLine($_)
        $_
    }
    $exitCode = $LASTEXITCODE
    $footer = '[ci-slot] {0:HH:mm:ss} finished: exit {1} after {2}; slot {3} freed' -f (Get-Date), $exitCode,
        (Format-Age $runStart), $slotNo
    $writer.WriteLine($footer)
    Write-Output $footer
} finally {
    if ($null -ne $writer) { $writer.Dispose() }
    if ($slotNo -gt 0) { Remove-Item -LiteralPath (Join-Path $stateDir "slot-$slotNo.json") -ErrorAction SilentlyContinue }
    if ($null -ne $slot) { $slot.Dispose() }
    if ($null -ne $turnstile) { $turnstile.Dispose() }
    Remove-Item -LiteralPath $waitFile -ErrorAction SilentlyContinue
}
exit $exitCode
