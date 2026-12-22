const
  TapirKey = '{#OwnKey}\Tapir';

function TapirIn(const Folder: String): String;
var
  Found: TFindRec;
  Names: TArrayOfString;
  I: Integer;
begin
  Result := '';
  if FindFirst(AddBackslash(Folder) + 'TapirAddOn*.apx', Found) then
  begin
    Result := AddBackslash(Folder) + Found.Name;
    FindClose(Found);
    Exit;
  end;
  Names := SubfoldersOf(Folder);
  for I := 0 to GetArrayLength(Names) - 1 do
    if Result = '' then
      Result := TapirIn(AddBackslash(Folder) + Names[I]);
end;

function TapirOfAnyPerson(Version: Integer): String;
var
  Keys: TArrayOfString;
  Root, Profile, Path: String;
  I: Integer;
begin
  Result := '';
  Root := 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList';
  if not RegGetSubkeyNames(HKLM64, Root, Keys) then
    Exit;
  for I := 0 to GetArrayLength(Keys) - 1 do
    if RegQueryStringValue(HKLM64, Root + '\' + Keys[I], 'ProfileImagePath', Profile) then
    begin
      Path := AddBackslash(Profile) + 'AppData\Local\Tapir\AC' + IntToStr(Version) + '\TapirAddOn_AC' + IntToStr(Version) + '_Win.apx';
      if FileExists(Path) then
        Result := Path;
    end;
end;

function IsOwnTapir(const Path: String): Boolean;
var
  Installed: String;
begin
  Result := RegQueryStringValue(HKLM64, TapirKey, Path, Installed) and FileExists(Path) and
    (CompareText(GetSHA256OfFile(Path), Installed) = 0);
end;

function ExistingTapir(Index: Integer): String;
begin
  Result := TapirIn(Archicads[Index].AddOns);
  if (Result <> '') and IsOwnTapir(Result) then
    Result := '';
  if Result = '' then
    Result := TapirOfAnyPerson(Archicads[Index].Version);
end;

function IsCompatibleTapir(const Path: String): Boolean;
var
  Major, Minor, Revision, Build: Word;
begin
  Result := GetVersionComponents(Path, Major, Minor, Revision, Build) and (Major = {#TapirMajor});
end;

function TapirFolder(Key: String): String;
begin
  Result := AddBackslash(Archicads[IndexOf(Key)].AddOns) + 'Tapir';
end;

function NeedsTapir(const Key: String): Boolean;
var
  Index: Integer;
  Existing: String;
begin
  Index := IndexOf(Key);
  Result := False;
  if Index < 0 then
    Exit;
  Existing := ExistingTapir(Index);
  Result := Existing = '';
  if not Result then
    Log('Tapir is already there and stays as it is: ' + Existing);
end;

function UnsuitableTapirs: String;
var
  I: Integer;
  Existing: String;
begin
  Result := '';
  for I := 0 to GetArrayLength(Archicads) - 1 do
  begin
    Existing := ExistingTapir(I);
    if (Existing <> '') and not IsCompatibleTapir(Existing) then
      Result := Result + #13#10 + Existing;
  end;
end;

procedure RememberTapir;
var
  Path: String;
begin
  Path := ExpandConstant(CurrentFileName);
  if not RegWriteStringValue(HKLM64, TapirKey, Path, GetSHA256OfFile(Path)) then
    RaiseException('Cannot write ' + TapirKey);
end;

procedure RemoveOwnTapirs;
var
  Paths: TArrayOfString;
  I: Integer;
begin
  if not RegGetValueNames(HKLM64, TapirKey, Paths) then
    Exit;
  for I := 0 to GetArrayLength(Paths) - 1 do
    if IsOwnTapir(Paths[I]) then
    begin
      Log('Removing the Tapir installed by this setup: ' + Paths[I]);
      DeleteFile(Paths[I]);
      RemoveDir(ExtractFileDir(Paths[I]));
    end
    else
      Log('Changed since this setup installed it, so it stays: ' + Paths[I]);
  RegDeleteKeyIncludingSubkeys(HKLM64, '{#OwnKey}');
end;

procedure StopOnlineChecks;
var
  ExitCode: Integer;
begin
  if not RegKeyExists(HKLM64, TapirKey) then
    Exit;
  if not ExecAsOriginalUser(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\set_tapir_online_checks.ps1') + '"',
    '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
    ExitCode := -1;
  Log('Setting Tapir''s onlineChecks ended with ' + IntToStr(ExitCode));
end;
