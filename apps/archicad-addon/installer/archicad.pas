const
  OpenReadWrite = $2;
  ShareDenyNone = $40;
  ReparsePoint = $400;

type
  TArchicad = record
    Version: Integer;
    Slot: Integer;
    Folder: String;
    AddOns: String;
  end;

var
  Archicads: array of TArchicad;

function VersionInName(const Name: String): Integer;
var
  Position: Integer;
  Digits: String;
begin
  Result := 0;
  Position := Pos('archicad', Lowercase(Name));
  if Position = 0 then
    Exit;
  Position := Position + Length('archicad');
  while (Position <= Length(Name)) and (Name[Position] = ' ') do
    Position := Position + 1;
  Digits := '';
  while (Position <= Length(Name)) and (Name[Position] >= '0') and (Name[Position] <= '9') do
  begin
    Digits := Digits + Name[Position];
    Position := Position + 1;
  end;
  Result := StrToIntDef(Digits, 0);
end;

function IsAddOnsName(const Name: String): Boolean;
begin
  Result := (CompareText(Name, 'Add-Ons') = 0) or
    (CompareText(Name, 'Extensões') = 0) or
    (CompareText(Name, 'Doplnky ArchiCADu') = 0) or
    (CompareText(Name, 'ArchiCAD-laajennukset') = 0) or
    (CompareText(Name, 'Extensions') = 0) or
    (CompareText(Name, 'Kiegészítök') = 0) or
    (CompareText(Name, 'Kiegészítők') = 0) or
    (CompareText(Name, '애드온') = 0) or
    (CompareText(Name, 'Dodatki') = 0) or
    (CompareText(Name, 'Расширения ArchiCAD') = 0) or
    (CompareText(Name, 'Extensiones ArchiCAD') = 0) or
    (CompareText(Name, 'Add-On''lar') = 0);
end;

function SubfoldersOf(const Folder: String): TArrayOfString;
var
  Found: TFindRec;
  Count: Integer;
begin
  Count := 0;
  SetArrayLength(Result, 0);
  if not FindFirst(AddBackslash(Folder) + '*', Found) then
    Exit;
  try
    repeat
      if ((Found.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0) and ((Found.Attributes and ReparsePoint) = 0) and
        (Found.Name <> '.') and (Found.Name <> '..') then
      begin
        SetArrayLength(Result, Count + 1);
        Result[Count] := Found.Name;
        Count := Count + 1;
      end;
    until not FindNext(Found);
  finally
    FindClose(Found);
  end;
end;

function HoldsMarker(const Folder: String; Depth: Integer): Boolean;
var
  Names: TArrayOfString;
  I: Integer;
begin
  Result := FileExists(AddBackslash(Folder) + 'XReadCfg.txt');
  if Result or (Depth = 0) then
    Exit;
  Names := SubfoldersOf(Folder);
  for I := 0 to GetArrayLength(Names) - 1 do
    if not Result then
      Result := HoldsMarker(AddBackslash(Folder) + Names[I], Depth - 1);
end;

function AddOnsFolderIn(const Folder: String): String;
var
  Names: TArrayOfString;
  Depth, I: Integer;
begin
  Result := '';
  Names := SubfoldersOf(Folder);
  for I := 0 to GetArrayLength(Names) - 1 do
    if (Result = '') and IsAddOnsName(Names[I]) then
      Result := AddBackslash(Folder) + Names[I];
  for Depth := 0 to 2 do
    for I := 0 to GetArrayLength(Names) - 1 do
      if (Result = '') and HoldsMarker(AddBackslash(Folder) + Names[I], Depth) then
        Result := AddBackslash(Folder) + Names[I];
end;

procedure AddArchicad(const Name, GivenFolder: String);
var
  Version, Slot, Count, I: Integer;
  Folder, AddOns: String;
begin
  Folder := RemoveBackslashUnlessRoot(RemoveQuotes(Trim(GivenFolder)));
  Version := VersionInName(Name);
  if (Version < {#FirstArchicad}) or (Version > {#LastArchicad}) or not FileExists(AddBackslash(Folder) + 'Archicad.exe') then
    Exit;
  Slot := 0;
  Count := GetArrayLength(Archicads);
  for I := 0 to Count - 1 do
  begin
    if CompareText(Archicads[I].Folder, Folder) = 0 then
      Exit;
    if Archicads[I].Version = Version then
      Slot := Slot + 1;
  end;
  AddOns := AddOnsFolderIn(Folder);
  if AddOns = '' then
  begin
    Log('No Add-Ons folder in ' + Folder);
    Exit;
  end;
  if Slot >= {#SlotsPerArchicad} then
  begin
    Log('More than {#SlotsPerArchicad} installations of one Archicad version, skipped: ' + Folder);
    Exit;
  end;
  SetArrayLength(Archicads, Count + 1);
  Archicads[Count].Version := Version;
  Archicads[Count].Slot := Slot;
  Archicads[Count].Folder := Folder;
  Archicads[Count].AddOns := AddOns;
  Log('Found Archicad ' + IntToStr(Version) + ': ' + AddOns);
end;

procedure FindInUninstallList;
var
  Keys: TArrayOfString;
  Root, Name, Folder: String;
  I: Integer;
begin
  Root := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall';
  if not RegGetSubkeyNames(HKLM64, Root, Keys) then
    Exit;
  for I := 0 to GetArrayLength(Keys) - 1 do
    if RegQueryStringValue(HKLM64, Root + '\' + Keys[I], 'DisplayName', Name) and
      RegQueryStringValue(HKLM64, Root + '\' + Keys[I], 'InstallLocation', Folder) then
      AddArchicad(Name, Folder);
end;

procedure FindInVendorKeys(const Key: String; Depth: Integer);
var
  Names: TArrayOfString;
  Value: String;
  I: Integer;
begin
  if RegGetValueNames(HKLM64, Key, Names) then
    for I := 0 to GetArrayLength(Names) - 1 do
      if RegQueryStringValue(HKLM64, Key, Names[I], Value) and (Pos(':\', Value) > 0) then
      begin
        Value := RemoveBackslashUnlessRoot(RemoveQuotes(Trim(Value)));
        AddArchicad(ExtractFileName(Value), Value);
      end;
  if (Depth > 0) and RegGetSubkeyNames(HKLM64, Key, Names) then
    for I := 0 to GetArrayLength(Names) - 1 do
      FindInVendorKeys(Key + '\' + Names[I], Depth - 1);
end;

procedure FindInProgramFiles;
var
  Vendors, Names: TArrayOfString;
  Root, Vendor: String;
  I, J: Integer;
begin
  Root := ExpandConstant('{commonpf64}');
  Vendors := SubfoldersOf(Root);
  for I := 0 to GetArrayLength(Vendors) - 1 do
    if Pos('graphisoft', Lowercase(Vendors[I])) = 1 then
    begin
      Vendor := AddBackslash(Root) + Vendors[I];
      Names := SubfoldersOf(Vendor);
      for J := 0 to GetArrayLength(Names) - 1 do
        AddArchicad(Names[J], AddBackslash(Vendor) + Names[J]);
    end;
end;

procedure FindArchicads;
begin
  SetArrayLength(Archicads, 0);
  FindInUninstallList;
  FindInVendorKeys('SOFTWARE\GRAPHISOFT', 4);
  FindInVendorKeys('SOFTWARE\GRAPHISOFT SE', 4);
  FindInProgramFiles;
end;

function IndexOf(const Key: String): Integer;
var
  I: Integer;
begin
  Result := -1;
  for I := 0 to GetArrayLength(Archicads) - 1 do
    if Key = IntToStr(Archicads[I].Version) + ':' + IntToStr(Archicads[I].Slot) then
      Result := I;
end;

function HasArchicad(const Key: String): Boolean;
begin
  Result := IndexOf(Key) >= 0;
end;

function PanelFolder(Key: String): String;
begin
  Result := AddBackslash(Archicads[IndexOf(Key)].AddOns) + 'WorkspacePanel';
end;

function IsProgramInUse(const Path: String): Boolean;
var
  Stream: TFileStream;
begin
  Result := False;
  try
    Stream := TFileStream.Create(Path, OpenReadWrite or ShareDenyNone);
    Stream.Free;
  except
    Result := True;
  end;
end;

function IsAnyArchicadRunning: Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 0 to GetArrayLength(Archicads) - 1 do
    if IsProgramInUse(AddBackslash(Archicads[I].Folder) + 'Archicad.exe') then
    begin
      Log('In use: ' + Archicads[I].Folder);
      Result := True;
    end;
end;
