# One session, with no changes to Startup.
param([switch]$NoDownload)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')
$bridgeScript = Find-BridgeScript
$runtime = Find-Runtime
if (-not $runtime) {
  if ($NoDownload) { throw 'Open Logseq or install Node 24 or newer.' }
  $runtime = Install-OfficialNode
}
Start-BridgeWithFallback $runtime $bridgeScript 'session'
