; Included by electron-builder (package.json > build.nsis.include).
; Installs the Interception driver together with the app when it is missing. It needs administrator
; rights, so Windows asks for consent; then the finish page offers to restart (the driver loads at boot).
; Already installed, or silent install (every automatic update re-runs this installer with /S):
; nothing happens, so an update never shows a Windows prompt. If the user declines, the app still
; installs and offers "Installer le pilote" in its Settings.

!define INTERCEPTION_SERVICE "SYSTEM\CurrentControlSet\Services\keyboard"

!macro customInstall
  ClearErrors
  ReadRegDWORD $0 HKLM "${INTERCEPTION_SERVICE}" "Start"
  ${If} ${Errors}
  ${AndIfNot} ${Silent}
    DetailPrint "Installation du pilote Interception (Windows demande l'autorisation)..."
    ExecShellWait "runas" "$INSTDIR\resources\interception\install-interception.exe" "/install" SW_HIDE
    ClearErrors
    ReadRegDWORD $0 HKLM "${INTERCEPTION_SERVICE}" "Start"
    ${If} ${Errors}
      DetailPrint "Pilote non installé : il reste disponible dans les Paramètres de l'appli."
    ${Else}
      DetailPrint "Pilote Interception installé : redémarre le PC pour l'activer."
      SetRebootFlag true
    ${EndIf}
  ${EndIf}
!macroend
