# Cursor for VS Code

**An independent AI coding assistant for desktop VS Code, using your existing Cursor account.**

This free, MIT-licensed client uses the supported Cursor SDK. It is unofficial and is not affiliated with or endorsed by Anysphere or Microsoft. Cursor's service, models, pricing and terms apply.

[Install](https://github.com/tj-barry/cursor-for-vscode/blob/main/INSTALL.md) · [Control Tower integration](https://github.com/tj-barry/cursor-for-vscode/blob/main/CONTROL_TOWER_UPGRADE.md) · [Features and platform support](https://github.com/tj-barry/cursor-for-vscode/blob/main/FEATURES.md) · [Security](https://github.com/tj-barry/cursor-for-vscode/blob/main/SECURITY.md)

## Install from the VS Code Marketplace

Search Extensions for **Cursor for VS Code (unofficial)** by **T.J. Barry Extensions**, or open the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=tj-barry.workspace-agent). Choose the pre-release version when offered. Run **Cursor: Setup SDK Runtime** after installation and then connect your Cursor account. This extension is free; provider usage may incur charges.

This is a preview. The Marketplace extension keeps the existing identifier `tj-barry.workspace-agent`. Updates are distributed through VS Code's extension update mechanism when enabled. An independently loaded Chrome companion must still be updated separately.

## Choose your installation

| Use case | Starting point |
| --- | --- |
| Standalone Cursor assistant | [Marketplace preview](https://marketplace.visualstudio.com/items?itemName=tj-barry.workspace-agent) or [v0.7.0 installation bundle](https://github.com/tj-barry/cursor-for-vscode/releases/tag/v0.7.0) |
| Control Tower engineering agent | [Verified 0.7.5 sideload and companion upgrade](https://github.com/tj-barry/cursor-for-vscode/blob/main/CONTROL_TOWER_UPGRADE.md) |
| Develop the extension | [Source development instructions](https://github.com/tj-barry/cursor-for-vscode/blob/main/FEATURES.md#build-from-source-developers-only) |

The public v0.7.0 bundle and Control Tower's verified 0.7.5 development candidate are different installations. Do not substitute the older public bundle for an existing Control Tower integration.

## What it does

- **Code and chat:** account-specific models, editor context, staged edits, scoped approvals and local conversation history.
- **Engineering:** optional parallel read-only review, workspace skills and limited trusted HTTP MCP integration.
- **Browser QA:** isolated Chrome or optional paired Chrome companion with managed tabs and cleanup.
- **Desktop QA:** experimental macOS native desktop interaction, subject to OS permissions.
- **Usage:** locally recorded provider-reported token usage and charges where available, with the official account dashboard as the billing authority.

## Quick start

1. Install desktop VS Code 1.110+ and Node.js 22.13+ with npm.
2. Install the Marketplace pre-release from Extensions, or extract a GitHub installation bundle and choose **Extensions: Install from VSIX**. For Control Tower, follow its pinned candidate guidance.
3. Run **Cursor: Setup SDK Runtime** and follow the generated official SDK installation command. Reload VS Code.
4. Open a trusted local workspace, run **Cursor: Connect Account**, then **Cursor: Open**.

The Cursor SDK is installed separately under the provider's terms. Follow the [full installation guide](https://github.com/tj-barry/cursor-for-vscode/blob/main/INSTALL.md) for upgrades and troubleshooting.

## Browser and desktop testing

[Chrome companion guide](https://github.com/tj-barry/cursor-for-vscode/blob/main/chrome-companion/README.md)

Prefer isolated Chrome when testing should not use your personal browser session. For an existing Chrome session, install the optional unpacked companion from the appropriate permanent bundle folder and pair it using **Cursor: Configure Chrome Companion**.

The companion shares the selected Chrome profile; managed-tab scope and cleanup matter. Updating a VSIX does not update a separately loaded unpacked Chrome companion. For Control Tower, follow the [pinned upgrade and verification instructions](https://github.com/tj-barry/cursor-for-vscode/blob/main/CONTROL_TOWER_UPGRADE.md).

macOS desktop testing requires the indicated helper's Accessibility and Screen Recording permissions. Do not grant unrelated helpers access or bypass enterprise policy. A connectivity diagnostic is not a completed application acceptance test.

## Platform status

| Capability | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Staged code, chat, history | Live preview | CI passed; live acceptance pending | CI passed; live acceptance pending |
| Browser QA | Live browser capability verified | Chrome required; live acceptance pending | Chrome required; live acceptance pending |
| Native sandbox | Live diagnostic passed | Disabled pending validation | Beta; validation pending |
| Native desktop | Experimental | Not implemented/validated | Not implemented |

See the [feature and platform reference](https://github.com/tj-barry/cursor-for-vscode/blob/main/FEATURES.md) for detailed constraints, privacy, usage and development instructions.

## License

[MIT](https://github.com/tj-barry/cursor-for-vscode/blob/main/LICENSE) · [Third-party notices](https://github.com/tj-barry/cursor-for-vscode/blob/main/THIRD_PARTY_NOTICES.md). The VSIX does not redistribute the proprietary Cursor SDK.
