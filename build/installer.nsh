!define KAROX_REGISTERED_APP_NAME "KAROX"
!define KAROX_CAPABILITIES_KEY "Software\KAROX\Capabilities"
!define KAROX_TORRENT_PROGID "KAROX.File.Torrent"
!define KAROX_MAGNET_PROGID "KAROX.Url.Magnet"
!define KAROX_PROTOCOL "karox"

; KAROX installs side by side with an independent Motrix. Never remove the
; motrix: or mo: URL handlers or any Motrix registration here: they belong to
; Motrix, not to KAROX.

!macro deleteStaleKaroxMagnetHandler
  ; Electron versions before installer-owned registration wrote URL handlers
  ; into HKCU at runtime. Remove a stale per-user magnet command only when it
  ; names this application's executable, so another client's handler (Motrix
  ; included) is never touched. This also prevents an old HKCU handler from
  ; shadowing a new all-users registration during a per-user -> per-machine
  ; update.
  ReadRegStr $0 HKCU "Software\Classes\magnet\shell\open\command" ""
  ${StrContains} $1 '\${APP_EXECUTABLE_FILENAME}"' $0
  ${if} $1 != ""
    DeleteRegKey HKCU "Software\Classes\magnet\shell"
  ${endif}
!macroend

!macro registerKaroxDefaultApps
  ; Advertise KAROX in Windows Settings > Apps > Default apps without
  ; changing the protected per-user default choice.
  WriteRegStr SHELL_CONTEXT "${KAROX_CAPABILITIES_KEY}" "ApplicationDescription" "${APP_DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "${KAROX_CAPABILITIES_KEY}" "ApplicationName" "${KAROX_REGISTERED_APP_NAME}"
  WriteRegStr SHELL_CONTEXT "${KAROX_CAPABILITIES_KEY}" "ApplicationIcon" '"$appExe",0'
  WriteRegStr SHELL_CONTEXT "${KAROX_CAPABILITIES_KEY}\FileAssociations" ".torrent" "${KAROX_TORRENT_PROGID}"
  WriteRegStr SHELL_CONTEXT "${KAROX_CAPABILITIES_KEY}\UrlAssociations" "magnet" "${KAROX_MAGNET_PROGID}"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${KAROX_REGISTERED_APP_NAME}" "${KAROX_CAPABILITIES_KEY}"

  ; Register application-specific ProgIDs so a Windows user choice always
  ; resolves to KAROX rather than a generic class another client can replace.
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_TORRENT_PROGID}" "" "Torrent File"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_TORRENT_PROGID}" "Content Type" "application/x-bittorrent"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_TORRENT_PROGID}\DefaultIcon" "" '"$INSTDIR\resources\torrent.ico",0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_TORRENT_PROGID}\shell" "" "open"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_TORRENT_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.torrent" "Content Type" "application/x-bittorrent"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.torrent\OpenWithProgids" "${KAROX_TORRENT_PROGID}"

  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}" "" "Magnet URI"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}" "Content Type" "application/x-magnet"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}\DefaultIcon" "" '"$appExe",0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}\shell" "" "open"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\magnet" "" "URL:Magnet URI"
  WriteRegStr SHELL_CONTEXT "Software\Classes\magnet" "Content Type" "application/x-magnet"
  WriteRegStr SHELL_CONTEXT "Software\Classes\magnet" "URL Protocol" ""

  ; karox: is proprietary and does not need a Default Apps user choice. Keep
  ; it installer-owned so deep links work without Electron writing HKCU keys.
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_PROTOCOL}" "" "URL:KAROX Protocol"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_PROTOCOL}" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_PROTOCOL}\DefaultIcon" "" '"$appExe",0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_PROTOCOL}\shell" "" "open"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KAROX_PROTOCOL}\shell\open\command" "" '"$appExe" "%1"'

  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro deleteKaroxDefaultApps
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${KAROX_REGISTERED_APP_NAME}"
  DeleteRegKey SHELL_CONTEXT "${KAROX_CAPABILITIES_KEY}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.torrent\OpenWithProgids" "${KAROX_TORRENT_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${KAROX_TORRENT_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${KAROX_MAGNET_PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${KAROX_PROTOCOL}"

  ; Generic .torrent/magnet metadata is shared with other clients, so leave it
  ; intact and remove only KAROX-owned registration.
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

; KAROX writes its Native Messaging manifests only into its own profile
; (src/main/bridge/native-messaging-installer.ts), never into Motrix's.
!define KAROX_NM_MANIFESTS "$APPDATA\KAROX\bridge\manifests"

; app.motrix.bridge is shared with a side-by-side Motrix. Remove a key only
; while it still names KAROX's own manifest; otherwise it is Motrix's.
!macro deleteOwnedSharedNativeMessagingKey VENDOR BROWSER
  ReadRegStr $0 HKCU "SOFTWARE\${VENDOR}\NativeMessagingHosts\app.motrix.bridge" ""
  ${if} $0 == "${KAROX_NM_MANIFESTS}\app.motrix.bridge.${BROWSER}.json"
    DeleteRegKey HKCU "SOFTWARE\${VENDOR}\NativeMessagingHosts\app.motrix.bridge"
  ${endif}
!macroend

!macro deleteKaroxNativeMessagingKeys
  ; app.karox.bridge is KAROX's own host name.
  DeleteRegKey HKCU "SOFTWARE\Google\Chrome\NativeMessagingHosts\app.karox.bridge"
  DeleteRegKey HKCU "SOFTWARE\Microsoft\Edge\NativeMessagingHosts\app.karox.bridge"
  DeleteRegKey HKCU "SOFTWARE\Mozilla\NativeMessagingHosts\app.karox.bridge"
  !insertmacro deleteOwnedSharedNativeMessagingKey "Google\Chrome" "chrome"
  !insertmacro deleteOwnedSharedNativeMessagingKey "Microsoft\Edge" "edge"
  !insertmacro deleteOwnedSharedNativeMessagingKey "Mozilla" "firefox"
!macroend

!macro customInstall
  ; Keep the dedicated torrent icon at a stable installed path. `File`
  ; resolves BUILD_RESOURCES_DIR to build/ for normal installers and to the
  ; staged signing-build-resources/ directory for restricted signing builds.
  ; Re-extracting it on every install also refreshes upgrades before the
  ; association is rewritten and the shell icon cache is notified below.
  File "/oname=$INSTDIR\resources\torrent.ico" "${BUILD_RESOURCES_DIR}\torrent.ico"
  !insertmacro deleteStaleKaroxMagnetHandler
  !insertmacro registerKaroxDefaultApps
!macroend

!macro customUnInstall
  ; electron-builder also runs the previous uninstaller during an update.
  ; Always remove the old install scope so a per-user registration cannot
  ; shadow a new per-machine registration. The new installer immediately
  ; rewrites the selected scope after an update.
  !insertmacro deleteKaroxDefaultApps

  ${ifNot} ${isUpdated}
    !insertmacro deleteKaroxNativeMessagingKeys

    ; Remove keys left by a previous 32-bit build as well.
    ${if} ${RunningX64}
      SetRegView 32
      !insertmacro deleteKaroxNativeMessagingKeys
      SetRegView 64
    ${endif}

    ; Remove only KAROX's generated manifests and preserve all other
    ; application data. Motrix's manifests folder is never touched.
    Delete "${KAROX_NM_MANIFESTS}\app.motrix.bridge.chrome.json"
    Delete "${KAROX_NM_MANIFESTS}\app.motrix.bridge.edge.json"
    Delete "${KAROX_NM_MANIFESTS}\app.motrix.bridge.firefox.json"
    Delete "${KAROX_NM_MANIFESTS}\app.karox.bridge.chrome.json"
    Delete "${KAROX_NM_MANIFESTS}\app.karox.bridge.edge.json"
    Delete "${KAROX_NM_MANIFESTS}\app.karox.bridge.firefox.json"
    RMDir "${KAROX_NM_MANIFESTS}"
  ${endif}
!macroend
