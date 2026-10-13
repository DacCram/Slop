Set WshShell = CreateObject("WScript.Shell")
strCmd = "node.exe ""C:\Users\pande\Documents\antigravity\zealous-hubble\scripts\run-persistent-tunnel.mjs"""
WshShell.Run strCmd, 0, False
