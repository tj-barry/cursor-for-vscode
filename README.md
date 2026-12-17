# Cursor for VS Code (unofficial)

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

## Installation

This is a pre-release. Build the extension with Node.js 22.13 or newer and npm:

```sh
npm ci
npm run check
npm test
npm run package:vsix
```

In VS Code, run **Extensions: Install from VSIX**, choose the resulting package, and open the **Cursor** tab in the Secondary Side Bar. The installed package does not include the proprietary Cursor SDK. Run **Cursor: Setup SDK Runtime**, copy the pinned npm install command, execute it in a terminal (PowerShell on Windows), and reload VS Code. This downloads the official SDK into the extension's private storage under Cursor's own terms. A separate installation is needed for each VS Code product/profile storage. Development mode uses the pinned SDK installed by `npm ci`.

Run **Cursor: Connect Account** for your personal or enterprise Cursor account. Enterprise attribution must be verified in the provider dashboard. Your Cursor subscription and organization policies govern access, billing and model availability. An extension ID/publisher change from a private development build requires a new sign-in; secret storage cannot automatically carry across IDs.

To develop without installing a VSIX:

```sh
code --new-window --extensionDevelopmentPath="$PWD" "$PWD/demo"
```

## Browser companion

Use **Cursor: Configure Chrome Companion**, select **Use existing Chrome / Pair companion**, and follow the instructions to load the included unpacked companion and paste its pairing code into Chrome. You may prefer isolated Chrome for testing accounts or environments that must not share the normal browser session. Leave user-owned tabs outside the managed tab group; the companion cleans up task-created tabs after each turn. Chrome's debugger and site-access controls still apply.

The companion is a separate unpacked extension, not distributed through the Chrome Web Store. The VS Code extension and companion are not expected to control browser credential, payment or host-file inputs. See [SECURITY.md](SECURITY.md).

## History, reviews, skills and MCP

- The clock button opens saved conversations for the currently selected account and workspace, with open and delete actions. Messages are stored locally in VS Code extension storage; they are not separately synchronized by the extension. Reopening a conversation uses bounded recent text as context, not a persistent underlying SDK session or restored edit checkpoints.
- Turn on **Parallel** when two read-only investigations would help. Reviewers get separate scoped virtual filesystems and a limited number of model steps. They cannot edit, run terminal commands, invoke MCP or control the desktop. Parallel mode is opt-in and uses staged rather than native execution. The provider may bill the additional requests. It is not unrestricted parallel write orchestration.
- **Skill** picks a local `.cursor/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md` for the next prompt. The selected instruction does not expand tool access, execute scripts, or bypass approvals.
- **MCP** connects to a user-selected trusted HTTP MCP endpoint (HTTPS or loopback HTTP). Only staged editing-capable turns use it. External calls requiring SDK approval respect the current scoped approval policy; Ask mode does not expose external MCP tools. No stdio process launching, OAuth, credential-bearing endpoint URLs, or automatic MCP configuration discovery in this preview. Verify each server's behavior before use.

## Platform status

| Capability | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Staged code, chat, history, account, usage | Ready for live preview | Designed; CI/host validation pending | Designed; CI/host validation pending |
| Browser QA | Live user-verified on macOS | Installed Chrome required; live validation pending | Installed Chrome required; live validation pending |
| Native sandbox shell | macOS live diagnostic passed | Disabled pending sandbox validation | Beta; validation pending |
| Native desktop UI | Experimental macOS Accessibility/Screen Recording | Not implemented/validated | Not implemented |

This is not a VS Code Marketplace certification, a production security assessment or a claim of feature parity with other assistants. Actual Windows native shell and desktop automation need independent Windows hardware/VM and boundary tests before activation.

## Usage and privacy

Tracked totals start when this version is used and are local to your selected account profile and installation, not a provider billing-cycle balance. Charges can be delayed, unavailable or zero for included usage. Cached token reads are reported separately where available and are not necessarily priced like uncached input. Use the official account dashboard for authoritative entitlement and charges.

See [SECURITY.md](SECURITY.md) for workspace, data, approval, chat-history and third-party tool considerations. The extension is free, but model usage may be billed by Cursor.

## License

Original extension source: [MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for dependencies and provider licensing. The Cursor SDK is not redistributed in the VSIX.
