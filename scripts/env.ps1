# Dot-source from the repo root before using node/npm in any PowerShell session:
#   . .\scripts\env.ps1
# Node.js is installed user-locally (no admin) under %LOCALAPPDATA%\Programs\node-v<ver>-win-x64.
# Picks the newest installed version so upgrades need no edits here.
$programs = Join-Path $env:LOCALAPPDATA 'Programs'
$nodeDirs = Get-ChildItem -Directory -Path $programs -Filter 'node-v*-win-x64' -ErrorAction SilentlyContinue |
    Sort-Object { [version]($_.Name -replace '^node-v(\d+\.\d+\.\d+).*$', '$1') } -Descending
if (-not $nodeDirs) {
    Write-Warning "Node.js not found under $programs. See AGENTS.md > Environment."
    return
}
$nodeDir = $nodeDirs[0].FullName
$npmGlobal = Join-Path $env:APPDATA 'npm'
$parts = $env:Path -split ';'
if ($parts -notcontains $nodeDir) { $env:Path = "$nodeDir;$npmGlobal;$env:Path" }
# Stop npm from opening browsers / prompting during automated runs.
$env:CI = if ($env:CI) { $env:CI } else { '' }
$env:NPM_CONFIG_FUND = 'false'
$env:NPM_CONFIG_AUDIT = 'false'
