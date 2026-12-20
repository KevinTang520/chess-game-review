#ifndef BundleDir
  #error BundleDir is required
#endif
#ifndef ReleaseVersion
  #error ReleaseVersion is required
#endif

[Setup]
AppId=ChessGameReview
AppName=Chess Game Review
AppVersion={#ReleaseVersion}
DefaultDirName={localappdata}\Programs\ChessGameReview
DefaultGroupName=Chess Game Review
UninstallDisplayIcon={app}\ChessGameReview.exe
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes
OutputBaseFilename=ChessGameReview-Windows-x64-Setup

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"

[Files]
Source: "{#BundleDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Chess Game Review"; Filename: "{app}\ChessGameReview.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Chess Game Review"; Filename: "{app}\ChessGameReview.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\ChessGameReview.exe"; WorkingDir: "{app}"; Description: "Open Chess Game Review"; Flags: nowait postinstall skipifsilent
