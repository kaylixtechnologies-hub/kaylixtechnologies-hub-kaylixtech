; AuthShield by KaylixSoft v3.3.1 — Commercial Single-File Windows Installer (.EXE)
; Compile on Windows with Inno Setup 6: ISCC.exe installer\AuthShield-Setup.iss
; Output: dist-commercial\AuthShield-KaylixSoft-Setup-v3.3.1.exe

#define MyAppName "AuthShield by KaylixSoft"
#define MyAppVersion "3.3.1"
#define MyAppPublisher "KaylixSoft Technologies"
#define MyAppOrg "KaylixSoft Fitness Group"
#define MyAppPort "3000"
#define MyLicenseTier "Professional"

[Setup]
AppId={{8D4F3B2E-9C41-4A8E-B592-KAYLIXAUTHSHIELD}}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\KaylixSoft\AuthShield
DefaultGroupName=AuthShield by KaylixSoft
AllowNoIcons=yes
OutputDir=..\dist-commercial
OutputBaseFilename=AuthShield-KaylixSoft-Setup-v{#MyAppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create Desktop shortcut to AuthShield Console"; GroupDescription: "Desktop Shortcuts:"
Name: "kioskicon"; Description: "Create Desktop shortcut for Full-Screen Entrance Terminal Kiosk"; GroupDescription: "Desktop Shortcuts:"
Name: "staffportal"; Description: "Create Desktop shortcut for /staff Portal (Recreational Bar & Accessories)"; GroupDescription: "Desktop Shortcuts:"
Name: "ngrokagent"; Description: "Download ngrok v3 agent for multi-site remote monitoring"; GroupDescription: "Optional Components:"
Name: "autostart"; Description: "Run AuthShield Access Control Service automatically on Windows startup"; GroupDescription: "Windows Service:"

[Files]
Source: "..\dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\server.ts"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\server\*"; DestDir: "{app}\server"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\src\*"; DestDir: "{app}\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\public\*"; DestDir: "{app}\public"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "..\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\tsconfig.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\vite.config.ts"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\index.html"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\metadata.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "AuthShield-KaylixSoft-Setup.ps1"; DestDir: "{app}\installer"; Flags: ignoreversion

[Dirs]
Name: "{app}\data"; Permissions: admins-full system-full
Name: "{app}\bin"; Permissions: admins-full system-full

[Icons]
Name: "{group}\AuthShield Console"; Filename: "http://localhost:{#MyAppPort}"
Name: "{group}\AuthShield Staff Portal"; Filename: "http://localhost:{#MyAppPort}/staff"
Name: "{group}\Uninstall AuthShield"; Filename: "{uninstallexe}"
Name: "{autodesktop}\AuthShield Console"; Filename: "http://localhost:{#MyAppPort}"; Tasks: desktopicon
Name: "{autodesktop}\AuthShield Staff Portal"; Filename: "http://localhost:{#MyAppPort}/staff"; Tasks: staffportal

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\AuthShield-KaylixSoft-Setup.ps1"" -InstallDir ""{app}"" -Port {#MyAppPort} -LicenseTier {#MyLicenseTier} -SkipFileCopy"; StatusMsg: "Downloading missing prerequisites (VC++, Node.js 22 LTS, npm packages) & configuring Windows service..."; Flags: waituntilterminated
Filename: "http://localhost:{#MyAppPort}"; Description: "Launch AuthShield by KaylixSoft Console"; Flags: shellexec postinstall skipifsilent

[UninstallRun]
Filename: "schtasks.exe"; Parameters: "/End /TN ""AuthShieldByKaylixSoft"""; Flags: runhidden
Filename: "schtasks.exe"; Parameters: "/Delete /TN ""AuthShieldByKaylixSoft"" /F"; Flags: runhidden
