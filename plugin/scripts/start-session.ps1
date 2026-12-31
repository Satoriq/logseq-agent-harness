# One session, with no changes to Startup.
param([switch]$NoDownload)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')
$orchestratorScript = Find-OrchestratorScript
$runtime = Find-Runtime
if (-not $runtime) {
  if ($NoDownload) { throw 'Open Logseq or install Node 24 or newer.' }
  $runtime = Install-OfficialNode
}
Start-OrchestratorWithFallback $runtime $orchestratorScript 'session'
