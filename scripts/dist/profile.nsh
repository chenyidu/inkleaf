; InkLeaf profiles are never part of the removable program file set.
; Only per-user installs may create a private profile beside the executable.
!macro InkPrivateDirectory name marker prefix
    ; A protected DACL at creation prevents inheriting write access for
    ; other users on a shared drive. The 32-bit NSIS stub uses a 12-byte SA.
    System::Call 'advapi32::ConvertStringSecurityDescriptorToSecurityDescriptorW(w "D:P(A;OICI;FA;;;OW)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)", i 1, *p .r0, p 0) i .r1'
    ${If} $1 != 0
      System::Call '*(i 12, p r0, i 0) p .r2'
      System::Call 'kernel32::CreateDirectoryW(w "$INSTDIR\${name}", p r2) i .r3'
      System::Free $2
      System::Call 'kernel32::LocalFree(p r0)'
      ${If} $3 != 0
        ClearErrors
        FileOpen $0 "$INSTDIR\${name}\${marker}" w
        IfErrors ${name}Done
        FileWriteUTF16LE $0 "${prefix}/1|$APPDATA\${PRODUCT_FILENAME}"
        FileClose $0
      ${EndIf}
    ${EndIf}
  ${name}Done:
!macroend

!macro InkCreateProfile
  ${If} $installMode == "CurrentUser"
  ${AndIfNot} ${FileExists} "$INSTDIR\data"
  ${AndIfNot} ${FileExists} "$INSTDIR\data\*.*"
    ; Electron may leave an empty roaming folder after a clean uninstall.
    ; Only an absent path or an ordinary, empty directory is safe to ignore.
    System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\${PRODUCT_FILENAME}") i .r0 ?e'
    Pop $1
    ${If} $0 == -1
      ${If} $1 != 2
      ${AndIf} $1 != 3
        Goto inkProfileDone
      ${EndIf}
    ${Else}
      IntOp $0 $0 & 0x410
      StrCmp $0 16 0 inkProfileDone
      System::Call 'shlwapi::PathIsDirectoryEmptyW(w "$APPDATA\${PRODUCT_FILENAME}") i .r0'
      StrCmp $0 1 0 inkProfileDone
    ${EndIf}
    !insertmacro InkPrivateDirectory data .inkleaf-profile InkLeaf
  ${EndIf}
  inkProfileDone:
  ; The sibling cache is opt-in. Never claim an existing cache directory.
  ${If} $installMode == "CurrentUser"
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\data") i .r0'
    IntOp $0 $0 & 0x410
    StrCmp $0 16 0 inkCacheDone
    ClearErrors
    FileOpen $0 "$INSTDIR\data\.inkleaf-profile" r
    IfErrors inkCacheDone
    FileReadUTF16LE $0 $1
    FileClose $0
    StrCmp $1 "InkLeaf/1|$APPDATA\${PRODUCT_FILENAME}" 0 inkCacheDone
    !insertmacro InkPrivateDirectory cache .inkleaf-cache InkLeafCache
  ${EndIf}
  inkCacheDone:
  ClearErrors
!macroend

; The upstream --delete-app-data switch bypasses the checkbox. Reject it
; on both setup and uninstall, including unattended runs.
!macro InkRejectDeleteSwitch
  ClearErrors
  ${GetParameters} $0
  ${GetOptions} $0 "--delete-app-data" $1
  ${IfNot} ${Errors}
    SetErrorLevel 2
    Quit
  ${EndIf}
  ClearErrors
!macroend

!macro customInit
  !insertmacro InkRejectDeleteSwitch
!macroend

!macro customUnInit
  !insertmacro InkRejectDeleteSwitch
  StrCpy $inkDelete ""
!macroend

!macro customUnWelcomePage
  UninstPage custom un.InkOptions un.InkConfirm
!macroend

!macro customHeader
!ifdef BUILD_UNINSTALLER
  Var inkDelete
  Var inkProfile
  Var inkCheck
  Var inkStage
  Var inkUnsafe
  Var inkCache
  Function un.InkDropCache
    Pop $4
    StrCpy $5 "$inkProfile\runtime\$4"
    System::Call 'kernel32::GetFileAttributesW(w r5) i .r0'
    IntOp $0 $0 & 0x410
    ${If} $0 == 1040
    ${AndIf} $inkCache != ""
      System::Call 'kernel32::CreateFileW(w r5, i 0, i 7, p 0, i 3, i 0x02000000, p 0) p .r0'
      ${If} $0 != -1
        System::Call 'kernel32::GetFinalPathNameByHandleW(p r0, w .r1, i ${NSIS_MAX_STRLEN}, i 0) i .r2'
        System::Call 'kernel32::CloseHandle(p r0)'
        ${If} $2 > 0
        ${AndIf} $1 == "\\?\$inkCache\$4"
          System::Call 'kernel32::RemoveDirectoryW(w r5)'
        ${EndIf}
      ${EndIf}
    ${ElseIf} $0 == 16
      Call un.InkDropOrdinary
    ${EndIf}
    ${If} $inkCache != ""
      StrCpy $5 "$inkCache\$4"
      Call un.InkDropOrdinary
    ${EndIf}
  FunctionEnd

  Function un.InkDropOrdinary
    System::Call 'kernel32::GetFileAttributesW(w r5) i .r0'
    IntOp $0 $0 & 0x410
    ${If} $0 == 16
      StrCpy $inkUnsafe 0
      Push "$5"
      Call un.InkInspect
      ${If} $inkUnsafe == 0
        RMDir /r "$5"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; Only derive paths from the current user's registered installation.
  Function un.InkProfile
    StrCpy $inkProfile ""
    ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ${If} $0 != $INSTDIR
    ${OrIf} $installMode != "CurrentUser"
      Return
    ${EndIf}
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\data") i .r0'
    IntOp $0 $0 & 0x410
    ${If} $0 == 16
      ClearErrors
      FileOpen $0 "$INSTDIR\data\.inkleaf-profile" r
      ${IfNot} ${Errors}
        FileReadUTF16LE $0 $1
        FileClose $0
        ${If} $1 == "InkLeaf/1|$APPDATA\${PRODUCT_FILENAME}"
          StrCpy $inkProfile "$INSTDIR\data"
          Return
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ; Older releases used the per-user roaming profile. Do not follow a link.
    System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\${PRODUCT_FILENAME}") i .r0'
    IntOp $0 $0 & 0x410
    ${If} $0 == 16
      ${If} ${FileExists} "$APPDATA\${PRODUCT_FILENAME}\session.json"
      ${AndIf} ${FileExists} "$APPDATA\${PRODUCT_FILENAME}\Local State"
        StrCpy $inkProfile "$APPDATA\${PRODUCT_FILENAME}"
      ${ElseIf} ${FileExists} "$APPDATA\${PRODUCT_FILENAME}\config\session.json"
      ${AndIf} ${FileExists} "$APPDATA\${PRODUCT_FILENAME}\runtime\Local State"
        StrCpy $inkProfile "$APPDATA\${PRODUCT_FILENAME}"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  Function un.InkOptions
    StrCpy $inkDelete ""
    StrCpy $inkCheck ""
    ${If} ${Silent}
    ${OrIf} ${isUpdated}
      Abort
    ${EndIf}
    Call un.InkProfile
    !insertmacro MUI_HEADER_TEXT "卸载 InkLeaf" "卸载会清理缓存，默认保留用户数据。"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 2u 100% 27u "将卸载以下目录中的 InkLeaf 程序文件。$\r$\n$INSTDIR"
    Pop $0
    ${If} $inkProfile != ""
      ${NSD_CreateCheckbox} 0 39u 100% 14u "同时删除用户数据"
      Pop $inkCheck
      ${NSD_SetState} $inkCheck ${BST_UNCHECKED}
      ${NSD_CreateLabel} 10u 60u 95% 79u "包括设置、历史记录、草稿、本地版本、批注、讨论稿和应用内的 Agent 配置。数据目录外的文档不受影响。$\r$\n$\r$\n$inkProfile"
      Pop $0
    ${Else}
      ${NSD_CreateLabel} 0 42u 100% 36u "没有识别到可删除的当前用户数据。只卸载程序文件。"
      Pop $0
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function un.InkConfirm
    StrCpy $inkDelete ""
    ${If} $inkCheck == ""
      Return
    ${EndIf}
    ${NSD_GetState} $inkCheck $0
    ${If} $0 == ${BST_CHECKED}
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "确定永久删除以下目录中的全部用户数据吗？$\r$\n$\r$\n$inkProfile$\r$\n$\r$\n未另行备份的草稿、批注、本地版本和讨论稿将无法恢复。" IDYES inkConfirmed
      Abort
      inkConfirmed:
      StrCpy $inkDelete "$inkProfile"
    ${EndIf}
  FunctionEnd

  ; Refuse recursive deletion if the profile contains a reparse point.
  Function un.InkInspect
    Exch $0
    Push $1
    Push $2
    Push $3
    FindFirst $1 $2 "$0\*.*"
    inkWalk:
      StrCmp $2 "" inkDone
      StrCmp $2 "." inkNext
      StrCmp $2 ".." inkNext
      System::Call 'kernel32::GetFileAttributesW(w "$0\$2") i .r3'
      IntOp $3 $3 & 0x410
      ${If} $3 == 16
        Push "$0\$2"
        Call un.InkInspect
        StrCmp $inkUnsafe 1 inkDone
      ${ElseIf} $3 != 0
        StrCpy $inkUnsafe 1
        Goto inkDone
      ${EndIf}
    inkNext:
      FindNext $1 $2
      Goto inkWalk
    inkDone:
    FindClose $1
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; A user who migrated from AppData may keep an alias for existing MCP
  ; registrations. Remove just the alias, and only for this exact profile.
  Function un.InkUnlinkAlias
    System::Call 'kernel32::GetFileAttributesW(w "$APPDATA\${PRODUCT_FILENAME}") i .r0'
    IntOp $0 $0 & 0x410
    ${If} $0 != 1040
      Return
    ${EndIf}
    System::Call 'kernel32::CreateFileW(w "$APPDATA\${PRODUCT_FILENAME}", i 0, i 7, p 0, i 3, i 0x02000000, p 0) p .r0'
    ${If} $0 != -1
      System::Call 'kernel32::GetFinalPathNameByHandleW(p r0, w .r1, i ${NSIS_MAX_STRLEN}, i 0) i .r2'
      System::Call 'kernel32::CloseHandle(p r0)'
      ${If} $2 > 0
      ${AndIf} $1 == "\\?\$INSTDIR\data"
        System::Call 'kernel32::RemoveDirectoryW(w "$APPDATA\${PRODUCT_FILENAME}")'
      ${EndIf}
    ${EndIf}
  FunctionEnd
!endif
!macroend

; Remove links only, never follow them. Delete only the known Chromium
; cache directories in an owned profile. Preserve all other files.
!macro InkDropCache child
  Push "${child}"
  Call un.InkDropCache
!macroend

!macro InkPurgeCache
  Call un.InkProfile
  StrCmp $inkProfile "" inkCacheEnd
  StrCpy $inkCache ""
  ${If} $inkProfile == "$INSTDIR\data"
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\cache") i .r0'
    IntOp $0 $0 & 0x410
    ${If} $0 == 16
      ClearErrors
      FileOpen $0 "$INSTDIR\cache\.inkleaf-cache" r
      ${IfNot} ${Errors}
        FileReadUTF16LE $0 $1
        FileClose $0
        StrCmp $1 "InkLeafCache/1|$APPDATA\${PRODUCT_FILENAME}" 0 +2
        StrCpy $inkCache "$INSTDIR\cache"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  System::Call 'kernel32::GetFileAttributesW(w "$inkProfile\runtime") i .r0'
  IntOp $0 $0 & 0x410
  StrCmp $0 16 0 inkCacheMarker
  !insertmacro InkDropCache "Cache"
  !insertmacro InkDropCache "Code Cache"
  !insertmacro InkDropCache "GPUCache"
  !insertmacro InkDropCache "GPUPersistentCache"
  !insertmacro InkDropCache "GrShaderCache"
  !insertmacro InkDropCache "ShaderCache"
  !insertmacro InkDropCache "DawnGraphiteCache"
  !insertmacro InkDropCache "DawnWebGPUCache"
  inkCacheMarker:
  ${If} $inkCache != ""
    Delete "$inkCache\.inkleaf-cache"
    RMDir "$inkCache"
  ${EndIf}
  inkCacheEnd:
  ClearErrors
!macroend

; Stage known program files on the same volume so that a locked file can
; abort the update and put earlier files back. Never move the profile.
!macro InkStageDir child
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\${child}") i .r0'
  ${If} $0 != -1
    IntOp $0 $0 & 0x410
    ${If} $0 != 16
      Goto inkRollback
    ${EndIf}
  ${EndIf}
  ClearErrors
  CreateDirectory "$inkStage\${child}"
  IfErrors inkRollback
!macroend

!macro InkStageFile child
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\${child}") i .r0'
  ${If} $0 != -1
    IntOp $0 $0 & 0x410
    ${If} $0 != 0
      Goto inkRollback
    ${EndIf}
    ClearErrors
    Rename "$INSTDIR\${child}" "$inkStage\${child}"
    IfErrors inkRollback
  ${EndIf}
!macroend

!macro InkRestoreFile child
  ${If} ${FileExists} "$inkStage\${child}"
    Rename "$inkStage\${child}" "$INSTDIR\${child}"
  ${EndIf}
!macroend

!macro InkRemoveEmpty child
  RMDir "$INSTDIR\${child}"
!macroend

!macro InkRemoveEmptyStage child
  RMDir "$inkStage\${child}"
!macroend

!macro customRemoveFiles
  !ifdef DELETE_APP_DATA_ON_UNINSTALL
    !error "Do not bypass InkLeaf's uninstall confirmation"
  !endif
  !include "${PROJECT_DIR}\dist\temp\program-files.nsh"
  SetOutPath "$TEMP"
  ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  StrCmp $0 "$INSTDIR" 0 inkStop
  ClearErrors
  GetTempFileName $inkStage "$INSTDIR"
  IfErrors inkStop
  Delete "$inkStage"
  IfErrors inkStop
  CreateDirectory "$inkStage"
  IfErrors inkStop
  !insertmacro InkProgramDirs InkStageDir
  !insertmacro InkProgramFiles InkStageFile
  RMDir /r "$inkStage"
  !insertmacro InkEmptyDirs InkRemoveEmpty
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  !insertmacro InkRemoveAssociations
  !insertmacro InkPurgeCache

  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
  ${AndIf} $inkDelete != ""
    Call un.InkProfile
    StrCmp $inkProfile $inkDelete 0 inkKeep
    StrCpy $inkUnsafe 0
    Push "$inkProfile"
    Call un.InkInspect
    StrCmp $inkUnsafe 1 inkKeep
    ${If} $inkProfile == "$INSTDIR\data"
      Call un.InkUnlinkAlias
    ${EndIf}
    ClearErrors
    RMDir /r "$inkProfile"
    IfErrors inkKeep
  ${EndIf}
  Goto inkDone
  inkKeep:
    MessageBox MB_ICONEXCLAMATION|MB_OK "用户数据未完全删除，请检查目录是否被占用、包含链接或已更改。$\r$\n$inkDelete"
  inkDone:
    RMDir "$INSTDIR"
    ClearErrors
    Goto inkEnd
  inkRollback:
    !insertmacro InkProgramFiles InkRestoreFile
    !insertmacro InkEmptyDirs InkRemoveEmptyStage
    RMDir "$inkStage"
  inkStop:
    SetErrorLevel 2
    Abort "无法安全移除程序文件，请确认安装路径并关闭正在使用 InkLeaf 的程序。"
  inkEnd:
!macroend
