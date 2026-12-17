!macro customInstall
  WriteRegStr HKCU "Software\Classes\InkLeaf.Document" "" "InkLeaf Markdown"
  WriteRegStr HKCU "Software\Classes\InkLeaf.Document\DefaultIcon" "" "$INSTDIR\resources\app.ico"
  WriteRegStr HKCU "Software\Classes\InkLeaf.Document\shell\open\command" "" '"$INSTDIR\InkLeaf.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\.md\OpenWithProgids" "InkLeaf.Document" ""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.md\shell\InkLeaf" "" "Open with InkLeaf"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.md\shell\InkLeaf" "Icon" "$INSTDIR\resources\app.ico"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.md\shell\InkLeaf\command" "" '"$INSTDIR\InkLeaf.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\.markdown\OpenWithProgids" "InkLeaf.Document" ""
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\InkLeaf" "" "Open with InkLeaf"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\InkLeaf" "Icon" "$INSTDIR\resources\app.ico"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\InkLeaf\command" "" '"$INSTDIR\InkLeaf.exe" "%1"'
!macroend
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\InkLeaf.Document"
  DeleteRegValue HKCU "Software\Classes\.md\OpenWithProgids" "InkLeaf.Document"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.md\shell\InkLeaf"
  DeleteRegValue HKCU "Software\Classes\.markdown\OpenWithProgids" "InkLeaf.Document"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\InkLeaf"
!macroend
