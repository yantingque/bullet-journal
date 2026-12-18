Option Explicit

Dim shell, files, folder, node, launcher, result
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
launcher = files.BuildPath(folder, "desktop.mjs")
node = "node.exe"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
shell.CurrentDirectory = folder

On Error Resume Next
result = shell.Run(Chr(34) & node & Chr(34) & " " & Chr(34) & launcher & Chr(34) & " --full", 0, True)
If Err.Number <> 0 Or result <> 0 Then
    MsgBox "Could not open Bullet Journal. Run Open-Desktop.cmd from the installation folder to see the error.", vbExclamation, "Bullet Journal"
End If
