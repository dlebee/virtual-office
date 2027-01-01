# Builds the Windows installer with WiX v5.
# Usage: packaging/windows/build-msi.ps1 -Version 1.2.3 -Arch x64 -BinDir build/amd64 -Out dist/Office.msi
param(
	[Parameter(Mandatory = $true)][string] $Version,
	[Parameter(Mandatory = $true)][ValidateSet('x64', 'arm64')][string] $Arch,
	[Parameter(Mandatory = $true)][string] $BinDir,
	[Parameter(Mandatory = $true)][string] $Out
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$names = @{}
foreach ($line in Get-Content (Join-Path $root 'packaging\app.env')) {
	if ($line -match '^([A-Z0-9_]+)="(.*)"$') { $names[$Matches[1]] = $Matches[2] }
}
$app = Join-Path $root $names.APP_DIR

$wixVersion = '5.0.2'
# Pinned hash: WiX builds the MSI before it is signed, so a tampered toolchain would get signed too.
$wixHash = 'F30EF0C74E2A986126539C5780BE93AC24E8136EAF723B1937B26272703AE173'
$feed = Join-Path ([IO.Path]::GetTempPath()) 'office-wix-feed'
New-Item -ItemType Directory -Force -Path $feed | Out-Null
$package = Join-Path $feed "wix.$wixVersion.nupkg"
if (-not (Test-Path $package)) {
	Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/wix/$wixVersion/wix.$wixVersion.nupkg" -OutFile $package
}
if ((Get-FileHash $package -Algorithm SHA256).Hash -ne $wixHash) { throw "hash mismatch for $package" }

if (-not (Get-Command wix -ErrorAction SilentlyContinue)) {
	# Install only from the verified local feed.
	$config = Join-Path $feed 'nuget.config'
	"<configuration><packageSources><clear /><add key=`"local`" value=`"$feed`" /></packageSources></configuration>" | Set-Content $config
	dotnet tool install --global wix --version $wixVersion --configfile $config | Out-Host
	if ($LASTEXITCODE -ne 0) { throw 'wix install failed' }
	$env:PATH += ";$env:USERPROFILE\.dotnet\tools"
}
# A wix that was already on PATH must be the pinned version too.
$haveWix = (wix --version | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $haveWix -notlike "$wixVersion*") { throw "wix $wixVersion is required (found '$haveWix'): dotnet tool update --global wix --version $wixVersion" }

# Microsoft's WebView2 installer comes with Wails, whose content go.sum pins. Check that it is really Microsoft's.
Push-Location $app
try { $wails = go list -m -f '{{.Dir}}' github.com/wailsapp/wails/v3 } finally { Pop-Location }
if ($LASTEXITCODE -ne 0 -or -not $wails) { throw 'the Wails module was not found' }
$webview2 = Join-Path $wails 'internal\commands\webview2\MicrosoftEdgeWebview2Setup.exe'
$signature = Get-AuthenticodeSignature $webview2
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
	throw "$webview2 is not signed by Microsoft ($($signature.Status))"
}

# MSI versions are numeric: 1.2.3-rc.1 installs as 1.2.3.
$msiVersion = ($Version -replace '^(\d+\.\d+\.\d+).*$', '$1')
if ($msiVersion -notmatch '^\d+\.\d+\.\d+$') { $msiVersion = '0.0.0' }

New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
wix build (Join-Path $PSScriptRoot 'app.wxs') `
	-arch $Arch `
	-d "Version=$msiVersion" -d "BinDir=$BinDir" -d "WebView2Setup=$webview2" `
	-d "IconFile=$(Join-Path $app 'build\windows\icon.ico')" `
	-d "AppName=$($names.APP_NAME)" -d "AppFile=$($names.APP_FILE)" -d "Description=$($names.APP_DESCRIPTION)" `
	-d "Publisher=$($names.PUBLISHER)" -d "Scheme=$($names.APP_SCHEME)" -d "AppId=$($names.APP_ID)" -d "UpgradeCode=$($names.WINDOWS_UPGRADE_CODE)" `
	-o $Out
if ($LASTEXITCODE -ne 0) { throw "wix build failed ($LASTEXITCODE)" }
# WiX writes a debug database next to the MSI; it isn't something to ship.
Remove-Item -Force -ErrorAction SilentlyContinue ([IO.Path]::ChangeExtension($Out, '.wixpdb'))
Write-Host "built $Out (MSI version $msiVersion)"
