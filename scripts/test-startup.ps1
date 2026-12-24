$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\Start-AtLogin.ps1')
$testMutex = 'Local\BulletJournal.StartupTest.' + [guid]::NewGuid().ToString('N')
$script:launchCount = 0
$launch = { $script:launchCount++ }
$result = Invoke-JournalStartup -MutexName $testMutex -RestoreWaitSeconds 0 -PostLaunchWaitSeconds 0 -WindowProbe { $true } -LaunchAction $launch
if ($result -ne 'existing-window' -or $script:launchCount -ne 0) { throw 'Existing window was launched again.' }
$result = Invoke-JournalStartup -MutexName $testMutex -RestoreWaitSeconds 0 -PostLaunchWaitSeconds 0 -WindowProbe { $false } -LaunchAction $launch
if ($result -ne 'launched' -or $script:launchCount -ne 1) { throw 'Missing window did not launch once.' }
$script:probes = 0
$result = Invoke-JournalStartup -MutexName $testMutex -RestoreWaitSeconds 2 -PostLaunchWaitSeconds 0 -WindowProbe { $script:probes++; return ($script:probes -ge 2) } -LaunchAction $launch
if ($result -ne 'existing-window' -or $script:launchCount -ne 1) { throw 'Browser restoration was not respected.' }
$job = Start-Job -ArgumentList $testMutex -ScriptBlock { param($name) $mutex = [System.Threading.Mutex]::new($false,$name); $null=$mutex.WaitOne(); 'locked'; Start-Sleep -Seconds 15; $mutex.ReleaseMutex(); $mutex.Dispose() }
try {
    $signal = $null
    for ($i=0; $i -lt 80 -and $signal -ne 'locked'; $i++) { Start-Sleep -Milliseconds 100; $signal = Receive-Job $job -Keep }
    if ($signal -ne 'locked') { throw 'Concurrent mutex test did not start.' }
    $result = Invoke-JournalStartup -MutexName $testMutex -RestoreWaitSeconds 0 -PostLaunchWaitSeconds 0 -WindowProbe { $false } -LaunchAction $launch
    if ($result -ne 'already-starting' -or $script:launchCount -ne 1) { throw 'Concurrent startup duplicated launch.' }
} finally { Stop-Job $job; Remove-Job $job }
# Compile and execute the actual native window detector; do not launch a real app.
$actualWindowDetected = Test-JournalDesktopWindow
Write-Output ('PASS: existing window, no window, delayed browser restore, concurrent startup; native detector=' + $actualWindowDetected)
