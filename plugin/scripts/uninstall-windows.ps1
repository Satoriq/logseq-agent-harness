# Stops the Orchestrator and removes it from sign-in. It keeps notes, chats, RAG data and a downloaded Node.
# ASCII only: Windows PowerShell 5.1 reads other characters in this file wrongly.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

# The Orchestrator itself knows best how to stop. Without a Node for it, removing the file is still enough.
try {
  $runtime = Find-Runtime
  if ($runtime) { $null = Invoke-Orchestrator -Runtime $runtime -Script (Find-OrchestratorScript) -Arguments 'agent uninstall' }
} catch {
  Write-Host "The running Orchestrator could not be stopped; it ends when you sign out. ($_)"
}
if (Test-Path -LiteralPath $startupFile) { Remove-Item -LiteralPath $startupFile -Force }

# The Logseq AI app needs the Orchestrator: it stops too. It stays installed; remove it in the plugin settings.
$helperRuntime = Join-Path $HOME '.local\share\logseq-ai\helper\runtime\'
try {
  Get-Process -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($helperRuntime, [StringComparison]::OrdinalIgnoreCase) } |
    Stop-Process -Force -ErrorAction SilentlyContinue
} catch {}

# Left by plugin versions before 0.1.123.
try { Unregister-ScheduledTask -TaskName 'Logseq AI Orchestrator' -Confirm:$false -ErrorAction SilentlyContinue } catch {}
Write-Host 'Removed the Logseq AI Orchestrator from sign-in. Local data was kept.'
