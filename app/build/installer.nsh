!define APP_PROGID "com.nitorel.surf"
!define VS_REDIST_EXE "vc_redist.x64.exe"
!define VS_REDIST_URL "https://aka.ms/vs/17/release/vc_redist.x64.exe"

!include "LogicLib.nsh"
!include "x64.nsh"

; Register as default browser / protocol handler and ensure VC++ x64 runtime is present
!macro customInstall
    ; Check 64-bit registry for Microsoft Visual C++ 2015-2022 Redistributable (14.x x64)
    StrCpy $R0 0
    StrCpy $R1 0
    StrCpy $R2 0
    ClearErrors
    SetRegView 64
    ReadRegDWORD $R0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
    ReadRegDWORD $R1 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Major"
    ReadRegDWORD $R2 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Minor"
    SetRegView lastused

    ${If} $R0 == 1
    ${AndIf} $R1 >= 14
    ${AndIf} $R2 >= 40
        DetailPrint "Visual C++ Redistributable (14.$R2 x64) zaten kurulu."
    ${Else}
        DetailPrint "Visual C++ Redistributable (x64) indiriliyor..."
        CreateDirectory "$TEMP\vcredist"

        ; NSISdl only supports plain HTTP; use Windows built-in curl.exe for HTTPS + redirects.
        nsExec::ExecToLog '"$SYSDIR\curl.exe" -fsSL --retry 2 --connect-timeout 15 -o "$TEMP\vcredist\${VS_REDIST_EXE}" "${VS_REDIST_URL}"'
        Pop $R0

        ${If} $R0 != 0
            DetailPrint "curl indirimi basarisiz ($R0), PowerShell ile deneniyor..."
            nsExec::ExecToLog `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri '${VS_REDIST_URL}' -OutFile '$TEMP\vcredist\${VS_REDIST_EXE}'"`
            Pop $R0
        ${EndIf}

        ${If} $R0 == 0
        ${AndIf} ${FileExists} "$TEMP\vcredist\${VS_REDIST_EXE}"
            DetailPrint "Visual C++ Redistributable kuruluyor..."
            ExecWait '"$TEMP\vcredist\${VS_REDIST_EXE}" /install /quiet /norestart' $R1
            ${If} $R1 == 0
            ${OrIf} $R1 == 3010
            ${OrIf} $R1 == 1638
                DetailPrint "Visual C++ Redistributable hazir (kod: $R1)."
            ${Else}
                DetailPrint "Visual C++ Redistributable kurulumu hata kodu dondu: $R1"
                MessageBox MB_OK|MB_ICONEXCLAMATION "Visual C++ Redistributable (x64) kurulumu tamamlanamadi (kod: $R1). Uygulama acilmazsa https://aka.ms/vs/17/release/vc_redist.x64.exe adresinden manuel kurabilirsiniz."
            ${EndIf}
        ${Else}
            DetailPrint "Visual C++ Redistributable indirilemedi (kod: $R0)."
            MessageBox MB_OK|MB_ICONEXCLAMATION "Visual C++ Redistributable (x64) indirilemedi. Uygulama acilmazsa https://aka.ms/vs/17/release/vc_redist.x64.exe adresinden kurup yeniden deneyebilirsiniz."
        ${EndIf}

        RMDir /r "$TEMP\vcredist"
    ${EndIf}

    DetailPrint "Register app as a possible handler for HTTP and HTTPS protocols"

    WriteRegStr HKLM "SOFTWARE\Clients\StartMenuInternet\${PRODUCT_NAME}\Capabilities\URLAssociations" "http" "${APP_PROGID}"
    WriteRegStr HKLM "SOFTWARE\Clients\StartMenuInternet\${PRODUCT_NAME}\Capabilities\URLAssociations" "https" "${APP_PROGID}"

    WriteRegStr HKLM "SOFTWARE\RegisteredApplications" "${PRODUCT_NAME}" "SOFTWARE\Clients\StartMenuInternet\${PRODUCT_NAME}\Capabilities"

    WriteRegStr HKCR "${APP_PROGID}" "" "${PRODUCT_NAME} URL"
    WriteRegStr HKCR "${APP_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
    WriteRegStr HKCR "${APP_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customUnInstall
    DetailPrint "Unregister app as a possible handler for HTTP and HTTPS protocols"

    DeleteRegValue HKLM "SOFTWARE\Clients\StartMenuInternet\${PRODUCT_NAME}\Capabilities\URLAssociations" "http"
    DeleteRegValue HKLM "SOFTWARE\Clients\StartMenuInternet\${PRODUCT_NAME}\Capabilities\URLAssociations" "https"
    DeleteRegValue HKLM "SOFTWARE\RegisteredApplications" "${PRODUCT_NAME}"
    DeleteRegKey HKCR "${APP_PROGID}"
!macroend
