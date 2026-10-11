Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strPath = "C:\Users\pande\Documents\antigravity\zealous-hubble\scripts\start-server.bat"

If fso.FileExists(strPath) Then
    ' Run hidden window (0) so no command prompt appears
    WshShell.Run "cmd.exe /c """ & strPath & """", 0, False
End If
