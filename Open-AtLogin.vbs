Option Explicit
Dim shell, files, folder, script, node, command
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
script = files.BuildPath(folder, "Start-AtLogin.ps1")
node = "node.exe"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File " & Chr(34) & script & Chr(34) & " -NodePath " & Chr(34) & node & Chr(34)
shell.Run command, 0, False
