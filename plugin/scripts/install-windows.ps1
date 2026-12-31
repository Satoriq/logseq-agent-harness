# Starts the Orchestrator now and at every sign-in, through your own Startup folder. No administrator needed.
#
# Runs it on Logseq's built-in Node. Without that: an installed Node, else the official one from nodejs.org.
# ASCII only: Windows PowerShell 5.1 reads other characters in this file wrongly.
param(
  # Don't print the Orchestrator token (the panel's setup logs the output and pairs by itself).
  [switch]$NoToken,
  # Fail instead of downloading Node.
  [switch]$NoDownload
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'lib.ps1')

$orchestratorScript = Find-OrchestratorScript
$runtime = Find-Runtime
if (-not $runtime) {
  if ($NoDownload) { throw "Logseq's program was not found. Open Logseq, or copy the setup command from the panel: it can download Node." }
  $runtime = Install-OfficialNode
}
Write-Host "Using $runtime"

Write-Host 'Installing or repairing the Logseq AI Orchestrator...'
Start-OrchestratorWithFallback $runtime $orchestratorScript 'agent install'

if (-not $NoToken) {
  Write-Host ''
  Write-Host 'The Logseq AI panel connects by itself within a few seconds. If it does not, paste this token into the Orchestrator token setting of the plugin:'
  Invoke-Orchestrator -Runtime $runtime -Script $orchestratorScript -Arguments 'token' | Out-Null
}
