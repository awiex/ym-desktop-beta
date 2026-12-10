!macro NSIS_HOOK_PREFINISHPAGE
  Var FinishAutostartCheckbox
  Var FinishAutostartState

  Function FinishPageShowAutostart
    ${IfNot} ${RebootFlag}
      ${NSD_CreateCheckbox} 120u 130u 195u 18u "Запускать Яндекс Музыку Beta при старте Windows"
      Pop $FinishAutostartCheckbox
      SetCtlColors $FinishAutostartCheckbox "${MUI_TEXTCOLOR}" "${MUI_BGCOLOR}"

      ReadRegStr $FinishAutostartState HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
      ${If} $FinishAutostartState != ""
        SendMessage $FinishAutostartCheckbox ${BM_SETCHECK} ${BST_CHECKED} 0
      ${EndIf}

      !ifndef MUI_FORCECLASSICCONTROLS
        ${If} ${IsHighContrastModeActive}
      !endif
          System::Call 'UXTHEME::SetWindowTheme(p$FinishAutostartCheckbox,w" ",w" ")'
      !ifndef MUI_FORCECLASSICCONTROLS
        ${EndIf}
      !endif
    ${EndIf}
  FunctionEnd

  Function FinishPageLeaveAutostart
    ${IfNot} ${RebootFlag}
      ${NSD_GetState} $FinishAutostartCheckbox $FinishAutostartState
      ${If} $FinishAutostartState = ${BST_CHECKED}
        WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --minimized"
      ${Else}
        DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishPageShowAutostart
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE FinishPageLeaveAutostart
!macroend