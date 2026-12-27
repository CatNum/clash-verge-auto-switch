# Run as the signed-in desktop user. The shortcut starts the GUI binary directly.
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'US-Monitor.exe'
$dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Clash-US-Monitor'
$target = Join-Path $dir 'US-Monitor.exe'
$startup = [Environment]::GetFolderPath('Startup', 'Create')
$link = Join-Path $startup 'Clash US Monitor.lnk'
$hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
if ((Test-Path -LiteralPath $link) -and ($shortcut.TargetPath -ne $target -or $shortcut.Arguments)) {
    throw 'The startup shortcut is already in use. No changes made.'
}

$session = (Get-Process -Id $PID).SessionId
$running = @(Get-Process -Name 'US-Monitor' -ErrorAction SilentlyContinue |
    Where-Object { $_.SessionId -eq $session })
$same = (Test-Path -LiteralPath $target) -and ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $hash)
if ($running.Count -gt 0 -and ($running.Count -ne 1 -or $running[0].Path -ne $target -or !$same)) {
    throw 'An older or different US-Monitor is still running. Exit it before upgrading.'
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
$shortcut.Description = 'Clash US Monitor - http://127.0.0.1:17896/'
$shortcut.Save()
if (!(Test-Path -LiteralPath $link) -or $shell.CreateShortcut($link).TargetPath -ne $target) {
    throw 'Unable to verify the current user startup shortcut.'
}
Write-Output 'Monitor running in background. Current-user sign-in shortcut verified.'
