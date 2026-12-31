# What the panel's buttons on Windows run, through logseq-ai-setup.cmd and logseq-ai-uninstall.cmd: the same
# scripts as the copyable commands, without a window. Nothing here prints or logs the Orchestrator token.
# ASCII only: Windows PowerShell 5.1 reads other characters in this file wrongly.
param([Parameter(Mandatory = $true)][ValidateSet('start', 'install', 'uninstall')][string]$Action)

$ErrorActionPreference = 'Stop'
$logFolder = Join-Path $env:LOCALAPPDATA 'LogseqAI'
$logFile = Join-Path $logFolder 'setup.log'
# The panel reads this one word to follow the progress: started, ok or failed.
$resultFile = Join-Path (Split-Path -Parent $PSScriptRoot) 'orchestrator\setup-result.txt'

function Write-Result([string]$Word) {
  Set-Content -LiteralPath $resultFile -Value $Word -Encoding ASCII
}

$visible = $env:LOGSEQ_AI_TERMINAL -eq '1'
$expected = if ($visible) { 'pending-terminal' } else { 'pending' }
if ((Get-Content -LiteralPath $resultFile -ErrorAction SilentlyContinue) -ne $expected) { exit 0 }

try {
  Write-Result 'started'
  New-Item -ItemType Directory -Path $logFolder -Force | Out-Null
  if ($visible) { Write-Host "Logseq AI Orchestrator - $Action" }
  if ($Action -eq 'start') {
    & (Join-Path $PSScriptRoot 'start-session.ps1') -NoDownload *> $logFile
  } elseif ($Action -eq 'install') {
    & (Join-Path $PSScriptRoot 'install-windows.ps1') -NoToken -NoDownload *> $logFile
  } else {
    & (Join-Path $PSScriptRoot 'uninstall-windows.ps1') *> $logFile
  }
  Write-Result 'ok'
} catch {
  $reason = "$_"
  Write-Result 'failed'
  try { Add-Content -LiteralPath $logFile -Value $reason -Encoding Unicode } catch {}
  if ($visible) { Write-Host "$reason - See $logFile" }
  exit 1
}
