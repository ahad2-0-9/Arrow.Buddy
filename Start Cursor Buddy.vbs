' Double-click to start Cursor Buddy without a console window. Quit from the tray icon.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run """" & dir & "\node_modules\electron\dist\Cursor Buddy.exe"" """ & dir & """", 0, False
