!ifdef BUILD_UNINSTALLER
  !include "LogicLib.nsh"
  !include "nsDialogs.nsh"

  Var /GLOBAL EraseAllMoodData
  Var /GLOBAL EraseDataDialog
  Var /GLOBAL EraseDataCheckbox

  Function un.CleanUninstallPageCreate
    nsDialogs::Create 1018
    Pop $EraseDataDialog
    ${If} $EraseDataDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0u 0u 300u 26u "Choose what to remove from this computer when uninstalling Mood Player:"
    Pop $R0

    ${NSD_CreateCheckbox} 0u 34u 300u 22u "Erase all Mood Player data, login info, cache, and logs (Recommended)"
    Pop $EraseDataCheckbox
    ${If} $EraseAllMoodData == "1"
      ${NSD_SetState} $EraseDataCheckbox ${BST_CHECKED}
    ${Else}
      ${NSD_SetState} $EraseDataCheckbox ${BST_UNCHECKED}
    ${EndIf}

    ${NSD_CreateLabel} 14u 60u 286u 54u "Removes encrypted Spotify tokens, Google Auth sessions, IndexedDB listening history, Chromium cache, LocalAppData updater files, and moodplayer:// protocol registry keys."
    Pop $R1

    nsDialogs::Show
  FunctionEnd

  Function un.CleanUninstallPageLeave
    ${NSD_GetState} $EraseDataCheckbox $R0
    ${If} $R0 == ${BST_CHECKED}
      StrCpy $EraseAllMoodData "1"
    ${Else}
      StrCpy $EraseAllMoodData "0"
    ${EndIf}
  FunctionEnd
!endif

!macro customUnInit
  StrCpy $EraseAllMoodData "1"
  ${ifNot} ${isUpdated}
    nsExec::ExecToStack 'taskkill /F /IM "Mood Player.exe" /T'
    Pop $R0
    Pop $R1
    Sleep 400
  ${endif}
!macroend

!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.CleanUninstallPageCreate un.CleanUninstallPageLeave
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${If} $EraseAllMoodData == "1"
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}

      RMDir /r "$APPDATA\mood-player"
      RMDir /r "$APPDATA\Mood Player"
      RMDir /r "$APPDATA\com.moodplayer.app"

      RMDir /r "$LOCALAPPDATA\mood-player"
      RMDir /r "$LOCALAPPDATA\Mood Player"
      RMDir /r "$LOCALAPPDATA\mood-player-updater"
      RMDir /r "$LOCALAPPDATA\Programs\mood-player"
      RMDir /r "$LOCALAPPDATA\Programs\Mood Player"

      DeleteRegKey HKCU "Software\Classes\moodplayer"
      DeleteRegKey HKCU "Software\mood-player"
      DeleteRegKey HKCU "Software\Mood Player"

      ${if} $installMode == "all"
        SetShellVarContext all
        DeleteRegKey HKLM "Software\Classes\moodplayer"
        DeleteRegKey HKLM "Software\mood-player"
        DeleteRegKey HKLM "Software\Mood Player"
      ${endif}

      RMDir /r "$INSTDIR"
      System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
    ${EndIf}
  ${endif}
!macroend
