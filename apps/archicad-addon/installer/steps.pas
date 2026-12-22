const
  UnsuitableTapirExitCode = 20;

var
  Workspace: String;
  Unsuitable: String;

function IsWorkspaceAddress(const Address: String): Boolean;
var
  Host: String;
  I: Integer;
begin
  Host := Lowercase(Address);
  Result := (Pos('https://', Host) = 1) and (Length(Host) > Length('https://'));
  Host := Copy(Host, Length('https://') + 1, Length(Host));
  for I := 1 to Length(Host) do
    if Pos(Host[I], 'abcdefghijklmnopqrstuvwxyz0123456789.-:') = 0 then
      Result := False;
end;

function InitializeSetup: Boolean;
begin
  Workspace := ExpandConstant('{param:WORKSPACE|}');
  if (Length(Workspace) > 0) and (Workspace[Length(Workspace)] = '/') then
    Workspace := Copy(Workspace, 1, Length(Workspace) - 1);
  FindArchicads;
  Result := True;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if (Workspace <> '') and not IsWorkspaceAddress(Workspace) then
    Result := CustomMessage('BadWorkspace')
  else if GetArrayLength(Archicads) = 0 then
    Result := CustomMessage('NoArchicad')
  else if IsAnyArchicadRunning then
    Result := CustomMessage('Running');
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  I: Integer;
begin
  Result := CustomMessage('FoundArchicad');
  for I := 0 to GetArrayLength(Archicads) - 1 do
    Result := Result + NewLine + Space + Archicads[I].Folder;
  if GetArrayLength(Archicads) = 0 then
    Result := CustomMessage('NoArchicad');
end;

procedure WriteInstallation(const Folder: String);
begin
  if not SaveStringToFile(AddBackslash(Folder) + 'installation.json', '{"workspaceUrl": "' + Lowercase(Workspace) + '"}' + #13#10, False) then
    RaiseException('Cannot write installation.json in ' + Folder);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  I: Integer;
begin
  if CurStep <> ssPostInstall then
    Exit;
  if Workspace <> '' then
    for I := 0 to GetArrayLength(Archicads) - 1 do
      WriteInstallation(AddBackslash(Archicads[I].AddOns) + 'WorkspacePanel');
  StopOnlineChecks;
  Unsuitable := UnsuitableTapirs;
  if Unsuitable <> '' then
  begin
    Log('Not a suitable Tapir:' + Unsuitable);
    SuppressibleMsgBox(CustomMessage('OldTapir') + #13#10 + Unsuitable, mbInformation, MB_OK, IDOK);
  end;
end;

function GetCustomSetupExitCode: Integer;
begin
  Result := 0;
  if Unsuitable <> '' then
    Result := UnsuitableTapirExitCode;
end;

function InitializeUninstall: Boolean;
begin
  FindArchicads;
  Result := not IsAnyArchicadRunning;
  if not Result then
    SuppressibleMsgBox(CustomMessage('Running'), mbError, MB_OK, IDOK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    RemoveOwnTapirs;
end;
