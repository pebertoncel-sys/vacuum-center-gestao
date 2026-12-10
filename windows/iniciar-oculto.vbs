' Executa o Vacuum Center sem abrir janela de comandos.
' Argumentos: (nenhum) = ligar | abrir = ligar e abrir o sistema | desligar | celulares
Dim sh, fso, base, acao, cmd
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
acao = ""
If WScript.Arguments.Count > 0 Then acao = LCase(WScript.Arguments(0))
cmd = "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & base & "\vacuum-center-auto.ps1"""
Select Case acao
  Case "abrir"     : sh.Run cmd & " ligar -AbrirNavegador", 0, False
  Case "desligar"  : sh.Run cmd & " desligar", 0, False
  Case "celulares"
    sh.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & base & "\pagina-acesso.ps1""", 0, True
    sh.Run """" & base & "\Acesso-Celulares.html""", 1, False
  Case Else        : sh.Run cmd & " ligar", 0, False
End Select
