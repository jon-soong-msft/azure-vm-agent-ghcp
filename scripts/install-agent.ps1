<#
.SYNOPSIS
  Installs the azure-vm-ops skill and agent into the GitHub Copilot CLI's
  discovery directories so they are available in every `copilot` session.

.DESCRIPTION
  Copies:
    skills/azure-vm-ops/          -> $COPILOT_HOME/skills/azure-vm-ops/
    .github/agents/azure-vm-ops.agent.md -> $COPILOT_HOME/agents/azure-vm-ops.agent.md

  COPILOT_HOME defaults to ~/.copilot. Re-run any time to update an existing
  install; use -Uninstall to remove.

.PARAMETER Uninstall
  Remove the installed skill and agent instead of installing.

.EXAMPLE
  pwsh -File scripts/install-agent.ps1
  pwsh -File scripts/install-agent.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

# Repo root is the parent of this script's directory.
$repoRoot = Split-Path -Parent $PSScriptRoot

# Resolve Copilot home (honor COPILOT_HOME override).
$copilotHome = if ($env:COPILOT_HOME) { $env:COPILOT_HOME } else { Join-Path $HOME '.copilot' }

$skillSrc  = Join-Path $repoRoot 'skills/azure-vm-ops'
$agentSrc  = Join-Path $repoRoot '.github/agents/azure-vm-ops.agent.md'
$skillDest = Join-Path $copilotHome 'skills/azure-vm-ops'
$agentDir  = Join-Path $copilotHome 'agents'
$agentDest = Join-Path $agentDir 'azure-vm-ops.agent.md'

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

if ($Uninstall) {
  Write-Step "Uninstalling azure-vm-ops from $copilotHome"
  if (Test-Path $skillDest) { Remove-Item $skillDest -Recurse -Force; Write-Host "Removed $skillDest" }
  if (Test-Path $agentDest) { Remove-Item $agentDest -Force;          Write-Host "Removed $agentDest" }
  Write-Step 'Done.'
  return
}

# Validate sources exist before touching the destination.
if (-not (Test-Path (Join-Path $skillSrc 'SKILL.md'))) {
  throw "Skill not found at $skillSrc. Run from the repo and ensure skills/azure-vm-ops/SKILL.md exists."
}
if (-not (Test-Path (Join-Path $skillSrc 'azure_guides.md'))) {
  Write-Warning "azure_guides.md is missing. Run 'npm run extract-pdf' first so the agent has its knowledge base."
}
if (-not (Test-Path $agentSrc)) {
  throw "Agent profile not found at $agentSrc."
}

Write-Step "Installing azure-vm-ops into $copilotHome"

# Skill: clean copy so removed files don't linger.
if (Test-Path $skillDest) { Remove-Item $skillDest -Recurse -Force }
New-Item -ItemType Directory -Path $skillDest -Force | Out-Null
Copy-Item -Path (Join-Path $skillSrc '*') -Destination $skillDest -Recurse -Force
Write-Host "Skill -> $skillDest"

# Agent profile.
New-Item -ItemType Directory -Path $agentDir -Force | Out-Null
Copy-Item -Path $agentSrc -Destination $agentDest -Force
Write-Host "Agent -> $agentDest"

Write-Step 'Installed.'
Write-Host ''
Write-Host 'Next steps:' -ForegroundColor Green
Write-Host '  1. Ensure you are signed in:  copilot  (then /login if prompted),  az login'
Write-Host '  2. Start Copilot CLI:         copilot'
Write-Host '  3. Select the agent:          /agent azure-vm-ops'
Write-Host '     ...or invoke per-run:      copilot --agent azure-vm-ops -p "List my Azure VMs"'
