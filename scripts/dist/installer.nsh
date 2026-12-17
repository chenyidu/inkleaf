!macro customInstall
  ; Offer InkLeaf in Open With. Do not change the user's default program.
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\shell\open\command" "" '"$INSTDIR\InkLeaf.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".txt" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".text" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".log" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".mdx" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".yaml" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".yml" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".json" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".toml" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".ini" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".cfg" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".conf" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".properties" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".xml" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".csv" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".tsv" ""
  WriteRegStr HKCU "Software\Classes\Applications\InkLeaf.exe\SupportedTypes" ".env" ""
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
  DeleteRegKey HKCU "Software\Classes\Applications\InkLeaf.exe"
  DeleteRegKey HKCU "Software\Classes\InkLeaf.Document"
  DeleteRegValue HKCU "Software\Classes\.md\OpenWithProgids" "InkLeaf.Document"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.md\shell\InkLeaf"
  DeleteRegValue HKCU "Software\Classes\.markdown\OpenWithProgids" "InkLeaf.Document"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.markdown\shell\InkLeaf"
!macroend
