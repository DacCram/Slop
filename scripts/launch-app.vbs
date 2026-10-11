Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strPath = "C:\Users\pande\Documents\antigravity\zealous-hubble\scripts\start-server.bat"

If fso.FileExists(strPath) Then
    ' Start server silently if not running
    WshShell.Run "cmd.exe /c """ & strPath & """", 0, False
End If

' Brief pause to allow server to spin up if starting cold
WScript.Sleep 1000

' Open default web browser to the app
WshShell.Run "http://localhost:5173"
