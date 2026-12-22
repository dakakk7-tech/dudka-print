; INSTALL_KILL_V1: close the running app before install (no /T: the updater is a child of the app and would be killed too)
!macro customCheckAppRunning
  nsExec::Exec `taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $R0
  Sleep 1500
  nsExec::Exec `taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $R0
  Sleep 500
!macroend
