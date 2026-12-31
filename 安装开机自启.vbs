Option Explicit
Dim fso, sh, root
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
sh.RegWrite "HKCU\Software\Microsoft\Windows\CurrentVersion\Run\GoldenFleece", "wscript.exe """ & root & "\GoldenFleece.vbs""", "REG_SZ"
MsgBox "GoldenFleece autostart enabled. Remove it with 'uninstall-autostart.vbs'.", 64, "GoldenFleece"
