!macro customInit
  ; Ensure 64-bit Windows 10 / 11 minimum
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "GymOS Connect requires 64-bit Windows 10 or Windows 11."
    Abort
  ${EndIf}
!macroend

!macro customInstall
  ; Stop existing GymOS Connect service and any legacy ADMS bridge service cleanly during upgrade/repair
  nsExec::ExecToLog 'sc.exe stop GymOSConnectBridge'
  nsExec::ExecToLog 'sc.exe stop ManAndMachineADMSBridge'
  nsExec::ExecToLog 'sc.exe config ManAndMachineADMSBridge start= disabled'
  Sleep 2000

  ; Create mutable ProgramData directories outside Program Files (preserving existing config/data/SQLite)
  SetShellVarContext all
  CreateDirectory "$APPDATA\GymOS Connect"
  CreateDirectory "$APPDATA\GymOS Connect\data"
  CreateDirectory "$APPDATA\GymOS Connect\logs"
  CreateDirectory "$APPDATA\GymOS Connect\config"

  ; Restrict ProgramData permissions: SYSTEM & Administrators full control, Users read/modify for desktop pairing
  nsExec::ExecToLog 'icacls "$APPDATA\GymOS Connect" /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(OI)(CI)F" "BUILTIN\Administrators:(OI)(CI)F" "BUILTIN\Users:(OI)(CI)M"'

  ; Install or update Windows Service via WinSW
  nsExec::ExecToLog '"$INSTDIR\resources\service\GymOS-Connect-Service.exe" uninstall'
  nsExec::ExecToStack '"$INSTDIR\resources\service\GymOS-Connect-Service.exe" install'
  Pop $0
  Pop $1
  DetailPrint "Service install exit code: $0 ($1)"
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONSTOP "GymOS Connect failed to register the Windows background service (exit code $0).$\r$\n$\r$\nCheck logs in $APPDATA\GymOS Connect\logs for details."
    Abort
  ${EndIf}

  nsExec::ExecToLog 'sc.exe failure GymOSConnectBridge reset= 86400 actions= restart/5000/restart/10000/restart/30000'
  nsExec::ExecToLog 'sc.exe failureflag GymOSConnectBridge 1'

  ; Start the background service and verify it reaches RUNNING state
  nsExec::ExecToStack 'sc.exe start GymOSConnectBridge'
  Pop $0
  Pop $1
  DetailPrint "Service start exit code: $0 ($1)"
  Sleep 2500

  nsExec::ExecToStack 'powershell.exe -NoProfile -NonInteractive -Command "if ((Get-Service -Name GymOSConnectBridge -ErrorAction SilentlyContinue).Status -eq ''Running'') { exit 0 } else { exit 1 }"'
  Pop $2
  Pop $3
  ${If} $2 != 0
    MessageBox MB_OK|MB_ICONSTOP "GymOS Connect Background Bridge service failed to start after installation (start code $0).$\r$\n$\r$\nPlease inspect $APPDATA\GymOS Connect\logs\GymOS-Connect-Service.wrapper.log and startup-error.log."
    Abort
  ${EndIf}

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
