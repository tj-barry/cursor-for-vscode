# Cursor for VS Code: feature and platform reference

> **Control Tower development candidate 0.7.5:** If upgrading for Control Tower, use the [candidate upgrade and verification guide](CONTROL_TOWER_UPGRADE.md), including the corrected Chrome companion worker (still version 0.1.1). The v0.7.0 release bundle below is not this candidate.


An independent AI coding assistant for VS Code using your existing Cursor account and the supported Cursor SDK. This free, MIT-licensed client is **not affiliated with or endorsed by Anysphere or Microsoft**. Cursor's SDK, service, models, usage, pricing and trademarks remain subject to their respective terms. The extension does not resell Cursor access.

## Features

- A compact **Cursor** tab in the Secondary Side Bar, with persistent personal and enterprise sign-in via VS Code SecretStorage.
- Account-specific model selection, including cost-optimized routing when advertised by the provider.
- Automatically captured active editor, selection, diagnostics and workspace context. Auto, Ask and Agent modes; scoped approval preferences.
- Read-only analysis, staged edits and a macOS/Linux native sandbox preview with source-change review.
- Local conversation history, resume with bounded recent context, and delete saved chats. History starts with this release; previously unsaved chats cannot be recovered.
- Browser testing in an isolated Chrome instance or an optional existing-Chrome companion, with managed tab groups, an in-page visual pointer, batched verified actions and end-of-task cleanup of task-created tabs.
- Usage by saved account: reported tokens, cache-read tokens where supplied, turns and available charged amounts. Account-wide allowance and spend are linked to the official Cursor dashboard rather than estimated.
- Optional two-way parallel read-only review (additional provider usage), explicit workspace skill selection, and preview support for one trusted HTTP MCP server in staged Agent/Auto.

## Quick install (no Marketplace account needed)

**[Download the complete installation bundle](https://github.com/tj-barry/cursor-for-vscode/releases/download/v0.7.0/cursor-for-vscode-0.7.0-install.zip)** for macOS, Windows or Linux. No Git checkout, source build or VS Code Marketplace account is required.

1. Install [desktop VS Code](https://code.visualstudio.com/) 1.110 or newer and [Node.js](https://nodejs.org/) 22.13 or newer (including npm).
2. Extract the ZIP somewhere permanent, then open VS Code's Command Palette and run **Extensions: Install from VSIX**. Select the included VSIX file.
3. Run **Cursor: Setup SDK Runtime**. Choose **Copy install command**, paste it into the VS Code terminal (PowerShell on Windows), let npm finish, then run **Developer: Reload Window**.
4. Open a trusted local folder, run **Cursor: Connect Account**, sign in to your personal or enterprise Cursor account, and run **Cursor: Open**.

**[Full installation, Chrome pairing, upgrades and troubleshooting guide](INSTALL.md)**

Prefer separate downloads? See the [v0.7.0 release assets](https://github.com/tj-barry/cursor-for-vscode/releases/tag/v0.7.0).

### Optional Chrome companion

The bundle includes an unpacked Chrome extension for testing in your existing browser session. Open `chrome://extensions`, enable Developer mode, click **Load unpacked**, then select the extracted `chrome-companion` folder. In VS Code, run **Cursor: Configure Chrome Companion > Use existing Chrome / Pair companion**. Paste the copied pairing code into the Chrome companion popup and click **Pair**. Select **Browser** or **Computer Auto** in the Cursor panel when testing an authorized site.

The existing-Chrome companion shares your normal browser session, including signed-in websites. Prefer the isolated browser for testing that should not use your existing session. The companion operates within managed tabs and cleans up task-created tabs at the end of a turn. Chrome, your organization and OS policies still apply. Read [SECURITY.md](SECURITY.md) before granting access.

### Build from source (developers only)

Use Node.js 22.13 or newer and npm:

```sh
npm ci
npm run check
npm test
npm run package:vsix
```

For development without installing a VSIX (from the repository root on macOS/Linux):

```sh
code --new-window --extensionDevelopmentPath="$PWD" "$PWD/demo"
```

The public VSIX contains the original client and redistributable dependencies, not the proprietary Cursor SDK. The SDK is installed separately into VS Code extension storage under the provider's terms. See [INSTALL.md](INSTALL.md) for first-time setup.

## History, reviews, skills and MCP

- The clock button opens saved conversations for the currently selected account and workspace, with open and delete actions. Messages are stored locally in VS Code extension storage; they are not separately synchronized by the extension. Reopening a conversation uses bounded recent text as context, not a persistent underlying SDK session or restored edit checkpoints.
- Turn on **Parallel** when two read-only investigations would help. Reviewers get separate scoped virtual filesystems and a limited number of model steps. They cannot edit, run terminal commands, invoke MCP or control the desktop. Parallel mode is opt-in and uses staged rather than native execution. The provider may bill the additional requests. It is not unrestricted parallel write orchestration.
- **Skill** picks a local `.cursor/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md` for the next prompt. The selected instruction does not expand tool access, execute scripts, or bypass approvals.
- **MCP** connects to a user-selected trusted HTTP MCP endpoint (HTTPS or loopback HTTP). Only staged editing-capable turns use it. External calls requiring SDK approval respect the current scoped approval policy; Ask mode does not expose external MCP tools. No stdio process launching, OAuth, credential-bearing endpoint URLs, or automatic MCP configuration discovery in this preview. Verify each server's behavior before use.

## Platform status

| Capability | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Staged code, chat, history, account, usage | Ready for live preview | Automated CI passed; live validation pending | Automated CI passed; live validation pending |
| Browser QA | Live user-verified on macOS | Installed Chrome required; live validation pending | Installed Chrome required; live validation pending |
| Native sandbox shell | macOS live diagnostic passed | Disabled pending sandbox validation | Beta; validation pending |
| Native desktop UI | Experimental macOS Accessibility/Screen Recording | Not implemented/validated | Not implemented |

This is not a VS Code Marketplace certification, a production security assessment or a claim of feature parity with other assistants. Actual Windows native shell and desktop automation need independent Windows hardware/VM and boundary tests before activation.

## Usage and privacy

Tracked totals start when this version is used and are local to your selected account profile and installation, not a provider billing-cycle balance. Charges can be delayed, unavailable or zero for included usage. Cached token reads are reported separately where available and are not necessarily priced like uncached input. Use the official account dashboard for authoritative entitlement and charges.

See [SECURITY.md](SECURITY.md) for workspace, data, approval, chat-history and third-party tool considerations. The extension is free, but model usage may be billed by Cursor.

## License

Original extension source: [MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for dependencies and provider licensing. The Cursor SDK is not redistributed in the VSIX.
