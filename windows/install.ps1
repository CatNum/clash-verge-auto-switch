# Run as the signed-in desktop user. The shortcut starts the GUI binary directly.
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'Clash-Verge-Auto-Switch.exe'
$dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Clash-Verge-Auto-Switch'
$target = Join-Path $dir 'Clash-Verge-Auto-Switch.exe'
$startup = [Environment]::GetFolderPath('Startup', 'Create')
$link = Join-Path $startup 'Clash Verge Auto Switch.lnk'
$hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$legacyTarget = Join-Path $env:LOCALAPPDATA 'Programs\Clash-US-Monitor\US-Monitor.exe'
$legacyLink = Join-Path $startup 'Clash US Monitor.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
if ((Test-Path -LiteralPath $link) -and ($shortcut.TargetPath -ne $target -or $shortcut.Arguments)) {
    throw 'The startup shortcut is already in use. No changes made.'
}

$session = (Get-Process -Id $PID).SessionId
$previous = @(Get-Process -Name US-Monitor -ErrorAction SilentlyContinue |
    Where-Object { $_.SessionId -eq $session -and $_.Path -eq $legacyTarget })
if ($previous.Count) {
    throw 'Exit the old US-Monitor.exe before upgrading.'
}
$running = @(Get-Process -Name 'Clash-Verge-Auto-Switch' -ErrorAction SilentlyContinue |
    Where-Object { $_.SessionId -eq $session })
$same = (Test-Path -LiteralPath $target) -and ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $hash)
if ($running.Count -gt 0 -and ($running.Count -ne 1 -or $running[0].Path -ne $target -or !$same)) {
    throw 'An older or different Clash Verge Auto Switch is still running. Exit it before upgrading.'
}
if (!$same) {
    [void][IO.Directory]::CreateDirectory($dir)
    Copy-Item -LiteralPath $source -Destination $target -Force
    if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $hash) {
        throw 'The installed executable does not match the downloaded file.'
    }
}
if ($running.Count -eq 0) {
    $process = Start-Process -FilePath $target -WorkingDirectory $dir -PassThru
} else {
    $process = $running[0]
}

# Verify that this process owns the panel before registering it for future logins.
$ready = $false
for ($i = 0; $i -lt 20 -and !$process.HasExited; $i++) {
    $listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 17896 -State Listen -ErrorAction SilentlyContinue
    if ($listener.OwningProcess -eq $process.Id) { $ready = $true; break }
    Start-Sleep -Milliseconds 250
}
if (!$ready) {
    if ($running.Count -eq 0 -and !$process.HasExited) { $process.Kill() }
    throw 'The monitor could not open 127.0.0.1:17896. Check the port and retry.'
}

$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = $dir
$shortcut.Description = 'Clash Verge Auto Switch - http://127.0.0.1:17896/'
$shortcut.Save()
if (!(Test-Path -LiteralPath $link) -or $shell.CreateShortcut($link).TargetPath -ne $target) {
    throw 'Unable to verify the current user startup shortcut.'
}
# Retire only a shortcut created by the old installer, after the new one is valid.
if (Test-Path -LiteralPath $legacyLink) {
    $old = $shell.CreateShortcut($legacyLink)
    if ($old.TargetPath -eq $legacyTarget -and !$old.Arguments) {
        $backup = Join-Path $dir ('previous-startup-' + [Guid]::NewGuid().ToString() + '.lnk.bak')
        Move-Item -LiteralPath $legacyLink -Destination $backup
    }
}
Write-Output 'Clash Verge Auto Switch running in background. Current-user sign-in shortcut verified.'
