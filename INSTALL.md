# Install Cursor for VS Code (unofficial)

> **Installing for Control Tower?** Follow [the 0.7.5 candidate guide](CONTROL_TOWER_UPGRADE.md) before using older release downloads. Upgrade both the VSIX and the unpacked Chrome companion; check the worker checksum even when Chrome reports 0.1.1. Re-pair and verify cleanup and desktop permissions.


## Marketplace installation (recommended for standalone use)

1. Open desktop VS Code 1.110+ and select **Extensions**.
2. Search for **Cursor for VS Code (unofficial)** by **T.J. Barry Extensions**, or open the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=tj-barry.workspace-agent). Select the pre-release channel and install.
3. Follow sections 4 and 5 for the required separately installed Cursor SDK and account setup. Use **Cursor: Configure Chrome Companion > Reveal Chrome companion folder** if you need the optional companion. Copy its complete folder to a permanent location before loading it into Chrome.
4. Enable normal VS Code extension auto-updates if desired. Independently installed Chrome companions are not automatically updated.

The following instructions cover the historical 0.7.0 GitHub release as an alternative. No Marketplace account, Chrome Web Store account, source build or clone is required for that alternative.

## 1. Download

[**Download the complete installation ZIP**](https://github.com/tj-barry/cursor-for-vscode/releases/download/v0.7.0/cursor-for-vscode-0.7.0-install.zip).

Extract it to a permanent folder you own (for example, `~/Applications/CursorForVSCode` on macOS, or `%LOCALAPPDATA%\CursorForVSCode` on Windows). Keep the extracted Chrome companion folder in place if you install it in Chrome.

The bundle contains:

- `cursor-for-vscode-0.7.0.vsix`: the VS Code extension.
- `chrome-companion/`: the optional unpacked Google Chrome extension (v0.1.1).
- `INSTALL.md`: this guide.
- `SHA256SUMS.txt`: checksums for the VSIX and companion files.
- `LICENSE`: MIT license for the original project.

Alternatively, download the [VSIX](https://github.com/tj-barry/cursor-for-vscode/releases/download/v0.7.0/cursor-for-vscode-0.7.0.vsix) and [Chrome companion ZIP](https://github.com/tj-barry/cursor-for-vscode/releases/download/v0.7.0/cursor-browser-companion-0.1.1.zip) separately. Only the VSIX is required for coding/chat.

## 2. Prerequisites

| Requirement | Details |
| --- | --- |
| VS Code | [Desktop VS Code](https://code.visualstudio.com/download), version 1.110 or newer. Use a local window and a workspace you trust. |
| Node.js + npm | [Node.js](https://nodejs.org/en/download), 22.13 or newer. Verify `node --version` and `npm --version` in the VS Code terminal. If you just installed Node, restart VS Code. |
| Cursor account | Personal or enterprise account with access to the supported Cursor SDK and models. Provider charges and enterprise policies apply. |
| Chrome (optional) | Google Chrome 120 or newer, with permission to load unpacked extensions. |

## 3. Install the VS Code extension

1. Open VS Code.
2. Open the Command Palette: **Cmd+Shift+P** (macOS) or **Ctrl+Shift+P** (Windows/Linux).
3. Search for **Extensions: Install from VSIX** and select the command.
4. Choose `cursor-for-vscode-0.7.0.vsix` from the extracted folder.
5. Reload VS Code if requested.

Alternatively, if the VS Code CLI is on your PATH, open a terminal in the extracted folder:

```sh
code --install-extension cursor-for-vscode-0.7.0.vsix
```

You do not need to sign into the VS Code Marketplace.

## 4. One-time Cursor SDK installation

The official proprietary Cursor SDK is deliberately not included in the MIT-licensed VSIX. Obtain it directly from npm under the provider's terms.

1. In the Command Palette, run **Cursor: Setup SDK Runtime**.
2. Choose **Copy install command**.
3. Open the integrated terminal (Terminal > New Terminal). On Windows, use PowerShell.
4. Paste the copied command, press Enter, and wait for npm to finish successfully. The command uses the official pinned package `@cursor/sdk@1.6.0` and installs it into this extension's private VS Code storage.
5. Run **Developer: Reload Window**.

You do not need to repeat this for every workspace. A different VS Code product/profile storage or a later required SDK version may need its own setup.

## 5. Connect your Cursor account

1. Open a local project folder in VS Code and trust it only if appropriate.
2. Run **Cursor: Connect Account** in the Command Palette.
3. Choose the intended personal or enterprise profile and complete the official Cursor browser sign-in. If requested, use the matching account email.
4. Run **Cursor: Open** to show the **Cursor** panel in the Secondary Side Bar.
5. Select a model from the model catalog and try a small read-only question about your open file.

Account credentials are saved in VS Code SecretStorage, so you should not have to log in every time. If switching from a development copy to this release, one new login may be necessary. Verify enterprise team attribution and billing in the official provider dashboard. Free extension does not mean free model usage.

## 6. Optional: install the Chrome companion

This enables browser testing in your existing Chrome session instead of an isolated test browser. Skip this section if you only want coding assistance.

1. In your normal Chrome profile, open `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked**, select the extracted `chrome-companion` folder itself (the folder containing `manifest.json`), and confirm. If you already loaded a different copy of the companion, don't load two copies; use the existing entry or remove the old one and load this permanent copy.
4. Find **Cursor Browser Companion (Independent)** in Chrome's Extensions menu (puzzle-piece icon), and optionally pin it.
5. Back in VS Code, run **Cursor: Configure Chrome Companion** and choose **Use existing Chrome / Pair companion**. Read the scope warning and confirm only if you want this browser backend. A pairing code is copied to your clipboard.
6. Open the companion popup in Chrome, paste the code into **Pairing code from VS Code**, then click **Pair**.
7. Wait for **Connected** in the popup. The extension uses a local authenticated connection to VS Code; keep the VS Code window open. Do not share the pairing code.

The companion files are also included inside the VSIX: use **Cursor: Configure Chrome Companion > Reveal Chrome companion folder** if you did not download the ZIP. We recommend the permanent extracted folder instead, so a VS Code extension update does not invalidate Chrome's load path.

### Try a browser test

In the Cursor panel, select **Browser** for a scoped site, or choose **Full access** and **Computer Auto** if you explicitly want the agent to select its own permitted test targets. Use only synthetic test data and websites you are authorized to test. Try:

> Open https://www.selenium.dev/selenium/web/web-form.html in a new Cursor-managed tab. Inspect the controls, enter synthetic text, select Two from the dropdown, submit the form, verify that Received! is displayed, and close the task-created tab.

Look for the Cursor tab group and visual agent pointer during interactions. Your existing tabs remain outside the managed group unless you explicitly use **Add current tab to Cursor** in the companion popup. The agent should clean up task-created tabs at turn end; review any remaining tabs.

**Privacy:** Existing-Chrome testing may use existing signed-in sessions. Relevant page content and screenshots may be sent to the hosted model. For separation from your regular browsing, use **Cursor: Configure Chrome Companion > Use isolated Chrome** instead. Credential, payment and host-file inputs are not supported by the browser QA tools in this preview. Some managed devices prohibit unpacked extensions or Chrome debugger permissions; follow your organization's policy rather than bypassing it.

## 7. Updates and removal

- Marketplace installations can receive updates automatically when VS Code extension auto-updates and the pre-release channel are enabled. Do not update active Control Tower agents mid-task; verify compatibility with the pinned candidate before changing versions.
- Check [GitHub Releases](https://github.com/tj-barry/cursor-for-vscode/releases) for newer packages; VSIX sideloads do not auto-update by default. Reinstall a newer VSIX through **Extensions: Install from VSIX** (same extension ID), then reload. Follow its release notes for any SDK changes.
- For a new Chrome companion version, extract it into a permanent folder, disconnect the old companion, remove its unpacked entry, load the new folder and pair again. If keeping the same folder, update its files while the companion is disabled and use Chrome's **Reload** control.
- To disconnect Chrome, click **Disconnect** in its popup and reset the pairing in VS Code. To remove the companion, use **Remove** at `chrome://extensions`.
- To remove the VS Code extension, disconnect the Cursor account in the panel, delete any saved chats you no longer want from conversation history, and uninstall the extension in the Extensions view. Uninstalling may leave local extension storage behind; review that separately if you need to erase it.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| VSIX is incompatible | Update desktop VS Code to 1.110 or newer. |
| SDK not installed | Run **Cursor: Setup SDK Runtime**, execute the copied npm command in a local terminal and reload. Check npm access and Node version. |
| Account or models missing | Reconnect through the official sign-in and verify your account and team policy. |
| Cursor panel not visible | Open a trusted local folder and run **Cursor: Open**. Show the Secondary Side Bar from the View menu if hidden. |
| Chrome Load unpacked is disabled | Check the browser's organization policy; use isolated Chrome or ask your administrator. |
| Chrome says Waiting for VS Code | Keep VS Code open, run **Cursor: Configure Chrome Companion** and pair again. Confirm that the companion is enabled in the same Chrome profile. If necessary, reset pairing and reconnect. |
| Browser tools not available | Check that **Browser** or **Computer Auto** is selected and the intended site/test scope is permitted. **Computer Auto** requires Full access. |
| Desktop or terminal features unavailable on Windows | Staged file editing, chat and browser QA are intended to work cross-platform, but live Windows host testing is pending. Native Windows shell and desktop automation are not available in this preview. |

For technical issues, report non-sensitive details at [GitHub Issues](https://github.com/tj-barry/cursor-for-vscode/issues). Never post account keys, pairing codes, customer data, or private logs.

See [README.md](https://github.com/tj-barry/cursor-for-vscode/blob/main/README.md) for features and [SECURITY.md](https://github.com/tj-barry/cursor-for-vscode/blob/main/SECURITY.md) for privacy and scope. This is an unofficial independent MIT-licensed preview, not a Cursor or Microsoft product.

Official background: [VS Code Install from VSIX](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix), [Chrome Load an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
