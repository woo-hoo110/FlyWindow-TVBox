param([string]$Compiler = 'makensis.exe')
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path "$PSScriptRoot/../dist/FlyWindow-TVBox-x64").Path
$version = (Get-Content -Raw -LiteralPath "$PSScriptRoot/../package.json" | ConvertFrom-Json).version
$packedVersion = (Get-Content -Raw -LiteralPath "$source/resources/app/package.json" | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $packedVersion -ne $version) {
    throw 'Run npm run package with the current release version before building the installer.'
}
$entries = Get-ChildItem -LiteralPath $source -Recurse -Force
$commands = foreach ($entry in ($entries | Sort-Object FullName -Descending)) {
    $verb = if ($entry.PSIsContainer) { 'RMDir' } else { 'Delete' }
    $relative = $entry.FullName.Substring($source.Length).Replace('$', '$$')
    '{0} "$INSTDIR{1}"' -f $verb, $relative
}
Set-Content -LiteralPath "$PSScriptRoot/../dist/uninstall-files.nsh" -Value $commands -Encoding UTF8BOM
& $Compiler /V2 /INPUTCHARSET UTF8 "/DVERSION=$version" "$PSScriptRoot/installer.nsi"
if ($LASTEXITCODE) { throw 'NSIS compilation failed' }

$dist = Split-Path $source
$files = @("FlyWindow-TVBox-$version-Setup-x64.exe", 'FlyWindow-TVBox-x64.zip')
$checksums = foreach ($file in $files) {
    $digest = (Get-FileHash -LiteralPath (Join-Path $dist $file) -Algorithm SHA256).Hash
    '{0}  {1}' -f $digest.ToLowerInvariant(), $file
}
Set-Content -LiteralPath "$dist/SHA256SUMS.txt" -Value $checksums -Encoding ascii
