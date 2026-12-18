' Double-click to start Arrow Buddy without a console window. Quit from the tray icon.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = dir & "\node_modules\electron\dist\Arrow Buddy.exe"
If Not fso.FileExists(exe) Then exe = dir & "\node_modules\electron\dist\electron.exe"
CreateObject("WScript.Shell").Run """" & exe & """ """ & dir & """", 0, False
