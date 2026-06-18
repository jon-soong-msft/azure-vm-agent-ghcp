# Azure VM Ops — a local GitHub Copilot SDK agent

> [!WARNING]
> **Demo / sample — not production ready.** This repository is a reference
> showcase for building local agents with the GitHub Copilot SDK. It has no test
> suite, no hardening, and no supportability guarantees, and it can run
> **state-changing Azure commands**. Use it only against non-critical
> subscriptions, review every action it proposes, and do not ship it as-is.

A desktop chat agent that runs **on your own machine**, built by wrapping the
**GitHub Copilot SDK** around the **Azure CLI**. It answers Azure questions from
a reference guide you supply and operates your Azure Virtual Machines — diagnose
first (read-only), then remediate (e.g. kill a runaway process) behind an
explicit confirmation gate — all under **your own** GitHub and Azure logins.

## Context

This repo is a **reference implementation** that shows how to build a custom,
local-first AI agent from two building blocks:

- the **GitHub Copilot SDK** (`@github/copilot-sdk`) for agentic reasoning,
  streaming, custom agents/skills, tool-calling, and per-command permission
  prompts; and
- the **Azure CLI** (`az`) as the agent's hands — the tool it actually uses to
  inspect and operate your infrastructure.

The example domain is **Azure VM operations**. The agent can:

1. **Answer Azure questions** grounded in a reference guide you supply (a PDF
   placed at `documents/azure_guides.pdf`, extracted into the skill — see
   [documents/README.md](documents/README.md)).
2. **Operate Azure Virtual Machines** with `az`: gather diagnostics (power
   state, CPU metrics, in-guest memory and top processes) and **remediate**
   issues such as killing a high-memory process — with a confirmation gate
   before anything state-changing.

It ships in two forms that share the same skill and agent definition:

- **A desktop chat app** ([`app/`](app)) — Electron + React + Fluent UI,
  streaming, built directly on the Copilot SDK. This is the centerpiece.
- **A CLI agent** — the same skill + agent installed into the GitHub Copilot CLI
  (`~/.copilot`) for a terminal-only experience.

## Rationale

What this project is meant to demonstrate:

- **The Copilot SDK as an application building block.** You don't need a hosted
  orchestration service to ship a capable agent. The SDK gives you streaming
  responses, skills, custom agent personas, tool-calling, and a permission
  callback you can wire straight into your own desktop UI.
- **Wrap the CLIs you already have.** Instead of building a bespoke Azure API
  integration, the agent drives the **Azure CLI**. Anything `az` can do becomes
  an agent capability, governed by the same Azure RBAC you already use. Swap the
  skill and the same pattern retargets the agent at any CLI-driven domain.
- **Local-first, bring-your-own-identity.** The app runs on your device under
  **your** GitHub Copilot entitlement and **your** Azure login. There is **no
  backend that you or anyone else hosts** — no middle-tier server, no telemetry
  sink, no shared service account. Your tokens stay on the machine and every
  command runs as you.
- **An honest trust boundary.** Local does not mean air-gapped: prompts and
  context are still sent to the GitHub Copilot model for inference, and `az`
  talks to the Azure control plane. The point is that **those are the only
  external calls, they go to services you already authenticate against directly,
  and nothing is routed through an intermediary you'd have to trust.**
- **Safety by construction.** Read-only diagnostics run freely; every
  state-changing action (process kill, VM stop/restart/deallocate, file write)
  is flagged and paused for explicit approval — enforced by the agent prompt
  **and** the SDK's permission callback surfaced in the UI.

---

![alt text](image.png)

## Getting Started

### Prerequisites

| Tool | Why | Check |
| --- | --- | --- |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli) + an active Copilot subscription | Runs the agent | `copilot --version` |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | VM info + remediation | `az version` |
| Node.js **22.5+** on your PATH | Required by the Copilot SDK runtime (`node:sqlite`) and the desktop-app sidecar; also runs the PDF extractor | `node --version` |
| PowerShell 7+ (`pwsh`) | Install script | `pwsh --version` |

You also need, on the target VMs, the **Virtual Machine Contributor** role (for
`az vm run-command invoke`, which reads memory/processes inside the guest).

---

### Set up the skill & knowledge base

From the repo root:

```powershell
# 1. Install tooling deps (pdf-parse) for the extraction script
npm install

# 2. (Optional) Supply a knowledge base: put your own PDF at
#    documents/azure_guides.pdf, then extract it into the skill.
#    See documents/README.md. Skip this to run without document grounding.
npm run extract-pdf

# 3. Install the skill + agent into the Copilot CLI (~/.copilot)
npm run install-agent
```

Then sign in to both services (each opens a browser):

```powershell
copilot      # then run /login if prompted
az login
```

To update after editing the skill/agent, re-run `npm run install-agent`.
To remove: `pwsh -File scripts/install-agent.ps1 -Uninstall`.

---

### Run as a CLI agent

Start an interactive session and select the agent:

```powershell
copilot
```
```
/agent azure-vm-ops
```

Or invoke it for a single prompt:

```powershell
copilot --agent azure-vm-ops -p "List my Azure VMs and their power state"
```

### Example prompts

- **Knowledge:** *"What is an Azure resource group, per the guide?"*
- **Discovery:** *"List my VMs and show which subscription I'm using."*
- **Diagnosis:** *"VM `web-01` in `rg-prod` feels slow — what's using the most
  memory?"*
- **Remediation (gated):** *"Kill the top memory hog on `web-01`."* → the agent
  shows the exact PID/process/command and waits for your **yes** before acting,
  then re-checks.

### Run the desktop app

From the repo root, after the skill/knowledge-base steps above:

```powershell
cd app
npm install     # downloads Electron; the first run is slow
npm run dev     # launches the streaming desktop chat app with HMR
```

The app loads the skill from `../skills` and the agent profile from
`../.github/agents` (override the root with `AZURE_VM_OPS_REPO`). It pins the
session to **`claude-opus-4.5`** and falls back to any Opus → any Claude → the
first available model if your login lacks it (override with `COPILOT_APP_MODEL`).

> **Node version:** the desktop app needs **system Node 22.5+ on your PATH** —
> see [The Node sidecar](#the-node-sidecar) below. Override the binary with
> `COPILOT_NODE` and the script path with `COPILOT_HOST_SCRIPT` if needed.

Build a distributable (optional):

```powershell
cd app
npm run package   # unpacked build (electron-builder --dir)
npm run dist      # installer for your OS
```

Packaging ships `../skills` and `../.github/agents` as `extraResources`; in a
packaged build the repo root resolves to `process.resourcesPath`, and the app
must also ship the sidecar and the `@github/copilot-sdk` / `@github/copilot`
packages (e.g. via `asarUnpack`) and still requires system Node 22.5+ on the
target machine.

---

## Authentication

Everything authenticates as **you**, on your machine — no credentials are stored
off-device.

**GitHub — for the Copilot SDK / CLI.** Three options, in order of preference:

- **Device flow** — set `GITHUB_OAUTH_CLIENT_ID` to a registered GitHub OAuth
  App client id; the app shows a user code and opens the verification page. This
  is a public-client flow, so **no client secret** is used or stored.
- **CLI login (default)** — with no client id set, the app reuses your local
  `copilot` CLI login (the SDK's `useLoggedInUser`). Sign in once with `copilot`
  (then `/login`).
- **Token** — `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, or `GITHUB_TOKEN` from the
  environment.

A successful Copilot session marks GitHub as connected in the UI.

**Azure — for `az`.** The **Azure login** button runs `az login` (it opens your
browser); status is read from `az account show`. Every `az` command runs under
your subscription and RBAC. The agent never logs in for you and never fabricates
credentials, subscription IDs, resource groups, or VM names — it discovers them
with read-only commands or asks.

**Where your data goes.** Tokens and the `az` session stay on your device. The
only outbound traffic is to the GitHub Copilot model (your prompt + context,
under your entitlement) and the Azure control plane (your VM operations) — no
third-party backend sits in between.

---

## Architecture Diagrams

### Components & trust boundary

```mermaid
flowchart LR
  subgraph dev["Your device — runs locally"]
    UI["Renderer<br/>React + Fluent UI"]
    Main["Electron main<br/>IPC + permission bridge"]
    Side["Sidecar copilot-host.mjs<br/>system Node 22.5+"]
    SDK["@github/copilot-sdk<br/>+ local runtime"]
    Skill["skills/azure-vm-ops<br/>+ .github/agents"]
    AZ["Azure CLI az"]
    UI -->|IPC| Main
    Main -->|stdio JSON| Side
    Side --> SDK
    SDK -->|loads| Skill
    SDK -->|shell tool| AZ
  end
  subgraph svc["Services you sign in to directly"]
    Model["GitHub Copilot<br/>model inference"]
    GH["GitHub auth"]
    ARM["Azure control plane<br/>your RBAC"]
  end
  SDK -.->|prompt + context| Model
  Side -.->|device flow / token| GH
  AZ -.->|VM operations| ARM
```

### Request lifecycle: diagnose, then remediate

```mermaid
sequenceDiagram
  actor U as You
  participant App as Desktop app
  participant SDK as Copilot SDK (sidecar)
  participant AZ as Azure CLI
  participant VM as Azure VM
  U->>App: web-01 is slow, what's using memory?
  App->>SDK: prompt, agent azure-vm-ops
  SDK->>AZ: az vm run-command invoke (read-only)
  AZ->>VM: ps / free in-guest
  VM-->>AZ: top processes by memory
  AZ-->>SDK: results
  SDK-->>App: streamed diagnosis + proposed fix
  App-->>U: shows PID, process, memory
  U->>App: Approve once
  App->>SDK: permission approve-once
  SDK->>AZ: kill PID (state-changing)
  AZ->>VM: terminate process
  SDK-->>App: re-check, confirm resolved
```

### Skill & agent loading

```mermaid
flowchart TD
  PDF["documents/azure_guides.pdf<br/>you supply, git-ignored"] -->|npm run extract-pdf| KB["azure_guides.md<br/>knowledge base"]
  RECIPES["SKILL.md<br/>az recipes + safety"] --> BUNDLE
  PERSONA[".github/agents/azure-vm-ops.agent.md<br/>persona"] --> BUNDLE
  KB --> BUNDLE["azure-vm-ops<br/>skill + agent"]
  BUNDLE -->|npm run install-agent| HOME["~/.copilot<br/>CLI agent"]
  BUNDLE -->|loaded at runtime by SDK| APP["Electron desktop app"]
  HOME --> CLI["copilot then /agent azure-vm-ops"]
```

### The Node sidecar

The Copilot runtime depends on `node:sqlite`, which exists only in **Node
22.5+**. Electron bundles an older Node (20) and the SDK launches its runtime
with the host process's Node, so running the SDK directly inside Electron's main
process fails with `ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite`.

To avoid this, the app runs the SDK in a small **sidecar**
([app/src/main/copilot-host.mjs](app/src/main/copilot-host.mjs)) launched with
your **system Node**. Electron's main process
([app/src/main/copilot-service.ts](app/src/main/copilot-service.ts)) talks to it
over newline-delimited JSON on stdio and relays events to the renderer — which
is why you need **Node 22.5+ on your PATH** (`node --version`).

```text
renderer (React) --IPC--> Electron main --stdio JSON--> copilot-host.mjs (system Node) --> Copilot SDK --> runtime
```

---

## Project structure

| Path | Purpose |
| --- | --- |
| `documents/` | Where you place your own source PDF (git-ignored; see [documents/README.md](documents/README.md)) |
| `scripts/extract-pdf.mjs` | PDF → Markdown extractor (`npm run extract-pdf`) |
| `scripts/install-agent.ps1` | Copies skill + agent into `~/.copilot` (`npm run install-agent`) |
| `skills/azure-vm-ops/SKILL.md` | `az` recipes (info + remediation) and the Safety Protocol |
| `skills/azure-vm-ops/azure_guides.md` | Generated knowledge base (git-ignored; created by the extractor) |
| `.github/agents/azure-vm-ops.agent.md` | Agent persona / system prompt |
| `app/` | Electron desktop app (React + Fluent UI) built on the Copilot SDK |
| `app/src/main/copilot-service.ts` | Spawns and bridges the Copilot SDK sidecar |
| `app/src/main/copilot-host.mjs` | Copilot SDK sidecar (runs under system Node 22.5+) |

---

## Design decisions

- **In-guest memory via `az vm run-command invoke`** (not SSH). Azure platform
  metrics expose CPU/disk/network but **not** guest memory, so the agent runs a
  small `ps`/`free` (Linux) or `Get-Process` (Windows) script through the Azure
  control plane — no inbound SSH/RDP, governed by Azure RBAC.
- **Agent `tools` left unset (full tool access).** Per GitHub's agent-profile
  spec, omitting `tools` grants all tools, guaranteeing the agent can run `az`
  (shell) and read the guide. Safety is enforced by the always-on Safety
  Protocol in the agent prompt **plus** the Copilot CLI's built-in per-command
  approval prompts.
- **Confirmation gate** for every state-changing action; least-forceful option
  first (SIGTERM before SIGKILL); OS-critical processes are never killed without
  an explicit, named instruction.

---

## Security notes

- The agent never fabricates credentials, subscription IDs, resource groups, or
  VM names — it discovers them with read-only commands or asks you.
- It will not log you in for you; it asks you to run `az login` / `/login`.
- Review the Copilot CLI approval prompts before allowing any command. Avoid
  blanket `--allow-all-tools` / `--yolo` with this agent, since it can run
  destructive VM operations.
- **Desktop app:** Electron runs with `contextIsolation` on, `nodeIntegration`
  off, a strict CSP, and all SDK / `az` access confined to the main process
  behind a typed `contextBridge`. Assistant Markdown renders with raw HTML
  disabled (XSS-safe).

---

## License

This project's source code is licensed under the [MIT License](LICENSE).

### Third-party content & data

- **Knowledge base:** this repo ships **no** reference document. You supply your
  own PDF under `documents/` (git-ignored). Do not commit copyrighted material —
  only use content you have the right to use. See
  [documents/README.md](documents/README.md).
- **Dependencies** keep their own licenses (Electron, Fluent UI, react-markdown,
  the GitHub Copilot SDK, etc.).
- **Note on dev dependencies:** `npm audit` reports advisories in build-chain
  packages (mostly `electron-builder`'s transitive `glob`/`tar`). These are not
  shipped at runtime; avoid `npm audit fix --force`, which pulls a breaking
  Electron major.
