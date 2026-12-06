!macro customInit
  ; Ensure 64-bit Windows 10 / 11 minimum
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "GymOS Connect requires 64-bit Windows 10 or Windows 11."
    Abort
  ${EndIf}
!macroend

!macro customInstall
  ; Stop existing service cleanly during upgrade/repair
  nsExec::ExecToLog 'sc.exe stop GymOSConnectBridge'
  Sleep 1500

  ; Create mutable ProgramData directories outside Program Files
  SetShellVarContext all
  CreateDirectory "$APPDATA\GymOS Connect"
  CreateDirectory "$APPDATA\GymOS Connect\data"
  CreateDirectory "$APPDATA\GymOS Connect\logs"
  CreateDirectory "$APPDATA\GymOS Connect\config"

  ; Restrict ProgramData permissions: SYSTEM & Administrators full control, Users read/modify for desktop pairing
  nsExec::ExecToLog 'icacls "$APPDATA\GymOS Connect" /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(OI)(CI)F" "BUILTIN\Administrators:(OI)(CI)F" "BUILTIN\Users:(OI)(CI)M"'

  ; Install or update Windows Service via WinSW
  nsExec::ExecToLog '"$INSTDIR\resources\service\GymOS-Connect-Service.exe" uninstall'
  nsExec::ExecToLog '"$INSTDIR\resources\service\GymOS-Connect-Service.exe" install'
  nsExec::ExecToLog 'sc.exe failure GymOSConnectBridge reset= 86400 actions= restart/5000/restart/10000/restart/30000'
  nsExec::ExecToLog 'sc.exe start GymOSConnectBridge'

  ; Configure restricted Windows Firewall rule (Private and Domain LAN profiles only, never Public)
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="GymOS Connect ADMS"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="GymOS Connect ADMS" dir=in action=allow protocol=TCP localport=8081 profile=private,domain description="Allow local biometric terminals to push ADMS events to GymOS Connect"'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'sc.exe stop GymOSConnectBridge'
  Sleep 1500
  nsExec::ExecToLog '"$INSTDIR\resources\service\GymOS-Connect-Service.exe" uninstall'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="GymOS Connect ADMS"'
!macroend
