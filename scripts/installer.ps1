param([string]$Compiler = 'makensis.exe')
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path "$PSScriptRoot/../dist/FlyWindow-TVBox-x64").Path
$entries = Get-ChildItem -LiteralPath $source -Recurse -Force
$commands = foreach ($entry in ($entries | Sort-Object FullName -Descending)) {
    $verb = if ($entry.PSIsContainer) { 'RMDir' } else { 'Delete' }
    $relative = $entry.FullName.Substring($source.Length).Replace('$', '$$')
    '{0} "$INSTDIR{1}"' -f $verb, $relative
}
Set-Content -LiteralPath "$PSScriptRoot/../dist/uninstall-files.nsh" -Value $commands -Encoding UTF8BOM
& $Compiler /V2 /INPUTCHARSET UTF8 "$PSScriptRoot/installer.nsi"
if ($LASTEXITCODE) { throw 'NSIS compilation failed' }
