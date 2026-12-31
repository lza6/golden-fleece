Option Explicit
Dim sh
Set sh = CreateObject("WScript.Shell")
On Error Resume Next
sh.RegDelete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run\GoldenFleece"
MsgBox "GoldenFleece autostart removed.", 64, "GoldenFleece"
