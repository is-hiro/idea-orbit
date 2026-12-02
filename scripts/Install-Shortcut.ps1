param(
    [ValidatePattern('^[^<>:"/\\|?*]+$')]
    [string] $ShortcutName = 'Idea Orbit'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
$locator = Get-Command py.exe -ErrorAction SilentlyContinue
if ($locator) {
    $pythonPath = & $locator.Source -3 -c 'import sys; print(sys.executable)'
} else {
    $locator = Get-Command python.exe -ErrorAction SilentlyContinue
    if (-not $locator) { throw 'Install Python 3 and try again.' }
    $pythonPath = & $locator.Source -c 'import sys; print(sys.executable)'
}
if ($LASTEXITCODE -ne 0 -or -not $pythonPath) { throw 'Install Python 3 and try again.' }

$pythonWindowed = Join-Path (Split-Path -Parent $pythonPath) 'pythonw.exe'
if (-not (Test-Path -LiteralPath $pythonWindowed -PathType Leaf)) {
    throw 'The installed Python distribution does not provide pythonw.exe.'
}

$shortcutPath = Join-Path $desktop "$ShortcutName.lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $pythonWindowed
$shortcut.Arguments = '"' + (Join-Path $root 'launch.py') + '"'
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = (Join-Path $root 'dist\favicon.ico') + ',0'
$shortcut.Description = 'Open Idea Orbit'
$shortcut.Save()
Write-Output $shortcutPath
