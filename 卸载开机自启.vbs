Option Explicit
Dim sh, msg
Set sh = CreateObject("WScript.Shell")
sh.RegDelete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run\GoldenFleece"
If Err.Number = 0 Then
    msg = "GoldenFleece autostart removed."
Else
    msg = "GoldenFleece autostart entry was not found or could not be removed."
End If
MsgBox msg, 64, "GoldenFleece"
