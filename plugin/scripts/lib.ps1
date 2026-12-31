# Shared by the Windows scripts. ASCII only: Windows PowerShell 5.1 reads other characters wrongly.
# It prefers cmdlets to .NET calls, which some managed computers block.

$minimumNodeMajor = 24
$downloadNodeMajor = 26
$orchestratorTimeoutSeconds = 120
$startupFile = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\logseq-ai-orchestrator.cmd'
$nodeRoot = Join-Path $env:LOCALAPPDATA 'LogseqAI\node'

function Find-OrchestratorScript {
  $pluginRoot = Split-Path -Parent $PSScriptRoot
  # A release has the Orchestrator inside the plugin; a checked-out repository has it beside the plugin.
  foreach ($root in @($pluginRoot, (Split-Path -Parent $pluginRoot))) {
    $candidate = Join-Path $root 'orchestrator\bin\logseq-ai-orchestrator.ts'
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
  }
  throw 'Logseq AI Orchestrator was not found next to this script. Reinstall the Logseq AI plugin, then try again.'
}

# Logseq.exe is a windowed program: PowerShell would not wait for it or see its output, so both go through files.
# Without ELECTRON_RUN_AS_NODE it would open Logseq; a real Node ignores the variable.
function Start-Runtime([string]$Runtime, [string]$ArgumentLine, [int]$TimeoutSeconds) {
  $name = 'logseq-ai-' + (Get-Random)
  $outFile = Join-Path $env:TEMP "$name.out.txt"
  $errorFile = Join-Path $env:TEMP "$name.err.txt"
  $previous = $env:ELECTRON_RUN_AS_NODE
  $process = $null
  try {
    $env:ELECTRON_RUN_AS_NODE = '1'
    $process = Start-Process -FilePath $Runtime -ArgumentList $ArgumentLine -NoNewWindow -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errorFile
    # Reading the handle now keeps the exit code readable later.
    $null = $process.Handle
    if (-not $process.HasExited) { Wait-Process -InputObject $process -Timeout $TimeoutSeconds -ErrorAction Stop }
    $process.WaitForExit()
    $lines = @(Get-Content -LiteralPath $outFile, $errorFile -Encoding UTF8 -ErrorAction SilentlyContinue)
    return @{ ExitCode = $process.ExitCode; Lines = $lines }
  } finally {
    $env:ELECTRON_RUN_AS_NODE = $previous
    if ($process -and -not $process.HasExited) { Stop-Process -InputObject $process -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $outFile, $errorFile -Force -ErrorAction SilentlyContinue
  }
}

function Test-Runtime([string]$Runtime) {
  if (-not $Runtime -or -not (Test-Path -LiteralPath $Runtime -PathType Leaf)) { return $false }
  try {
    $answer = Start-Runtime -Runtime $Runtime -ArgumentLine '-p process.versions.node' -TimeoutSeconds 20
    $version = @($answer.Lines)[0]
    return ($version -match '^(\d+)\.') -and ([int]$Matches[1] -ge $minimumNodeMajor)
  } catch { return $false }
}

# The running Logseq comes first: it can be installed or unpacked anywhere.
function Find-Runtime {
  $candidates = @()
  $candidates += @(Get-Process -Name 'Logseq' -ErrorAction SilentlyContinue | ForEach-Object { $_.Path } | Select-Object -Unique)
  $candidates += Join-Path $env:LOCALAPPDATA 'Programs\Logseq\Logseq.exe'
  foreach ($folder in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
    if ($folder) { $candidates += Join-Path $folder 'Logseq\Logseq.exe' }
  }
  $candidates += @(Get-Command 'node.exe' -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
  $candidates += @(Get-ChildItem -LiteralPath $nodeRoot -Filter 'node.exe' -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
  $nodes = @()
  foreach ($folder in @($env:ProgramFiles, $env:LOCALAPPDATA, $env:USERPROFILE)) {
    if ($folder) { $nodes += Join-Path $folder 'nodejs\node.exe' }
  }
  foreach ($folder in @($env:NVM_SYMLINK, $env:FNM_MULTISHELL_PATH)) {
    if ($folder) { $nodes += Join-Path $folder 'node.exe' }
  }
  $nodes += @($candidates | Where-Object { $_ -like '*\node.exe' })
  if ($env:LOGSEQ_AI_TERMINAL -eq '1') { $candidates = $nodes + $candidates } else { $candidates += $nodes }
  foreach ($candidate in ($candidates | Select-Object -Unique)) {
    if (Test-Runtime $candidate) { return $candidate }
  }
  return $null
}

# Prints what the Orchestrator says and returns its exit code.
function Invoke-Orchestrator([string]$Runtime, [string]$Script, [string]$Arguments) {
  $answer = Start-Runtime -Runtime $Runtime -ArgumentLine ('"{0}" {1}' -f $Script, $Arguments) -TimeoutSeconds $orchestratorTimeoutSeconds
  foreach ($line in $answer.Lines) { Write-Host $line }
  return $answer.ExitCode
}

function Install-OfficialNode {
  $architecture = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
  $base = "https://nodejs.org/dist/latest-v$downloadNodeMajor.x"
  $temp = Join-Path $env:TEMP ('logseq-ai-node-' + (Get-Random))
  New-Item -ItemType Directory -Path $temp -Force | Out-Null
  # Older Windows 10 does not offer TLS 1.2 by itself.
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
  try {
    $manifestPath = Join-Path $temp 'SHASUMS256.txt'
    Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt" -OutFile $manifestPath
    $entry = Get-Content -LiteralPath $manifestPath | Where-Object { $_ -match "\s(node-v[\d.]+-$architecture\.zip)$" } | Select-Object -First 1
    if (-not $entry) { throw "nodejs.org did not list a $architecture archive." }
    $expectedHash, $archive = $entry -split '\s+'
    $archivePath = Join-Path $temp $archive
    Write-Host "Downloading the official Node $downloadNodeMajor for $architecture..."
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$archive" -OutFile $archivePath
    $actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
    if ($actualHash -ne $expectedHash) { throw 'The Node download checksum did not match nodejs.org. Nothing was installed.' }
    $folder = $archive -replace '\.zip$', ''
    $target = Join-Path $nodeRoot $folder
    if (-not (Test-Path -LiteralPath $target)) {
      New-Item -ItemType Directory -Path $nodeRoot -Force | Out-Null
      Expand-Archive -LiteralPath $archivePath -DestinationPath $temp -Force
      Move-Item -LiteralPath (Join-Path $temp $folder) -Destination $target
    }
    $node = Join-Path $target 'node.exe'
    if (-not (Test-Runtime $node)) { throw "The downloaded Node does not run here. Install Node $minimumNodeMajor or newer from nodejs.org, then run this command again." }
    return $node
  } finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# If the detached Node child cannot start, let Windows launch it directly.
# Read the configured port, never stop another process and never change sign-in preferences here.
function Start-OrchestratorWithFallback([string]$Runtime, [string]$Script, [string]$Operation) {
  try {
    if ((Invoke-Orchestrator $Runtime $Script $Operation) -eq 0) { return }
  } catch { Write-Host "First launch failed. $_" }
  $login = $Operation -eq 'agent install'
  if ($login -and -not (Test-Path -LiteralPath $startupFile)) { throw 'Could not register the Orchestrator in Startup.' }
  $data = if ($env:LOGSEQ_AI_DATA_DIR) { $env:LOGSEQ_AI_DATA_DIR } else { Join-Path $env:USERPROFILE '.local\share\logseq-ai' }
  $config = Join-Path $data 'config.json'
  $port = 47615
  if (Test-Path -LiteralPath $config) {
    $settings = Get-Content -Raw -Encoding UTF8 -LiteralPath $config | ConvertFrom-Json
    if ($settings.port) { $port = [int]$settings.port }
  }
  function Test-Listener {
    try {
      $health = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$port/v1/health" -TimeoutSec 2 -MaximumRedirection 0
      return $health.ok -and $health.name -eq 'logseq-ai-orchestrator'
    } catch { return $false }
  }
  if (Test-Listener) { throw "Another Orchestrator still answers on port $port. Stop it and try again." }
  $logDir = Join-Path $data 'logs'
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
  $log = Join-Path $logDir 'orchestrator-start.err.log'
  $previous = $env:ELECTRON_RUN_AS_NODE
  $oldAgent = $env:LOGSEQ_AI_AGENT
  try {
    $env:ELECTRON_RUN_AS_NODE = '1'
    $env:LOGSEQ_AI_AGENT = if ($login) { '1' } else { $null }
    $arguments = if ($login) { '"{0}" start' -f $Script } else { '"{0}" start --session' -f $Script }
    $process = Start-Process -FilePath $Runtime -ArgumentList $arguments -WorkingDirectory (Split-Path -Parent $Script) -WindowStyle Hidden -PassThru -RedirectStandardError $log -RedirectStandardOutput (Join-Path $logDir 'orchestrator-start.out.log')
    foreach ($attempt in 1..60) {
      Start-Sleep -Milliseconds 500
      if ($process.HasExited) { break }
      if (Test-Listener) { return }
    }
    throw "The Orchestrator did not start. Check $log"
  } finally {
    $env:ELECTRON_RUN_AS_NODE = $previous
    $env:LOGSEQ_AI_AGENT = $oldAgent
  }
}
