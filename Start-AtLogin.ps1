param([string]$NodePath = 'node.exe')

function Test-JournalDesktopWindow {
    if (-not ('JournalStartup.Windows' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
namespace JournalStartup {
    public static class Windows {
        private delegate bool WindowCallback(IntPtr window, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int length);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
        public static bool HasJournalWindow() {
            bool found = false;
            EnumWindows((window, parameter) => {
                if (!IsWindowVisible(window)) return true;
                var text = new StringBuilder(1024);
                GetWindowText(window, text, text.Capacity);
                if (!Regex.IsMatch(text.ToString(), @"^子彈筆記(?:\s*[-–—]\s*(?:Google Chrome|Microsoft Edge))?$")) return true;
                uint processId;
                GetWindowThreadProcessId(window, out processId);
                try {
                    var name = Process.GetProcessById((int)processId).ProcessName;
                    if (name == "chrome" || name == "msedge") { found = true; return false; }
                } catch (ArgumentException) { }
                return true;
            }, IntPtr.Zero);
            return found;
        }
    }
}
'@
    }
    return [JournalStartup.Windows]::HasJournalWindow()
}

function Invoke-JournalStartup {
    param(
        [string]$Node = 'node.exe',
        [string]$Launcher = (Join-Path $PSScriptRoot 'desktop.mjs'),
        [string]$MutexName = 'Local\BulletJournal.StartAtLogin',
        [int]$RestoreWaitSeconds = 15,
        [int]$PostLaunchWaitSeconds = 10,
        [scriptblock]$WindowProbe = { Test-JournalDesktopWindow },
        [scriptblock]$LaunchAction
    )
    $mutex = [System.Threading.Mutex]::new($false, $MutexName)
    $owned = $false
    try {
        try { $owned = $mutex.WaitOne(0) }
        catch [System.Threading.AbandonedMutexException] { $owned = $true }
        if (-not $owned) { return 'already-starting' }
        # Browser session restoration can race Windows Startup. Give it time first.
        for ($attempt = 0; $attempt -le $RestoreWaitSeconds; $attempt++) {
            if (& $WindowProbe) { return 'existing-window' }
            if ($attempt -lt $RestoreWaitSeconds) { Start-Sleep -Seconds 1 }
        }
        if ($LaunchAction) { & $LaunchAction }
        else {
            if (-not (Test-Path -LiteralPath $Launcher -PathType Leaf)) { throw 'Journal desktop launcher not found.' }
            Start-Process -FilePath $Node -ArgumentList ('"' + $Launcher + '"') -WorkingDirectory (Split-Path -LiteralPath $Launcher) -WindowStyle Hidden
        }
        # Keep the mutex while the browser is creating its window.
        if ($PostLaunchWaitSeconds -gt 0) { Start-Sleep -Seconds $PostLaunchWaitSeconds }
        return 'launched'
    }
    finally {
        if ($owned) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
}

if ($MyInvocation.InvocationName -ne '.') { Invoke-JournalStartup -Node $NodePath }
