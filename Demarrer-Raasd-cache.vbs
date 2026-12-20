' Lance Raasd en arrière-plan, sans fenêtre. Journal : data\raasd.log
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
If Not fso.FolderExists(dir & "\data") Then fso.CreateFolder(dir & "\data")
sh.Run "cmd /c node --disable-warning=ExperimentalWarning server\index.js >> data\raasd.log 2>&1", 0, False
