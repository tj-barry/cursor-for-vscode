# Control Tower integration: Cursor 0.7.5 candidate upgrade

This is the corrected development candidate used for Control Tower testing on macOS on 2026-12-20. It is not the public v0.7.0 release. For this candidate use source revision `32711e3284b062a4f5914f0ba7a8a5a70043159b` on `fix/control-tower-companion-cleanup`. [PR #2](https://github.com/tj-barry/cursor-for-vscode/pull/2) is the code review path. The associated Chrome companion still reports **0.1.1**: its worker changed without a manifest version bump. The fix reconciles stale task/tab ownership so a task can clean its own created managed tabs, without trying to close unrelated tabs. Upgrading only the VSIX does not update an independently loaded unpacked extension.

## Safe upgrade on another machine

1. Read README.md, INSTALL.md and SECURITY.md. Verify local VS Code >=1.110, Node >=22.13 with npm, Chrome >=120, the approved Cursor account/team and device policy. Record installed extension versions, profile, companion path and current pairing state without recording keys. Pause or drain active agent/browser work before updating; keep the existing session/history/settings storage.
2. In a separate tools checkout, never the application repository, run:
   ~~~sh
   git clone https://github.com/tj-barry/cursor-for-vscode.git cursor-075
   cd cursor-075
   git fetch origin fix/control-tower-companion-cleanup
   git switch --detach 32711e3284b062a4f5914f0ba7a8a5a70043159b
   git rev-parse HEAD
   npm ci
   npm run check
   npm test
   npm run package:vsix
   ~~~
   Stop on failures, inspect the resulting package and record its SHA-256. The expected extension ID is `tj-barry.workspace-agent`, version 0.7.5. The installed Trivia Tracker candidate VSIX checksum was `a0ef9328890080b0883d6fb5cdd33848fd63d6e1ab46a6ea958e84e9a160089b`; archive metadata may differ when rebuilt. Do not substitute the v0.7.0 release.
3. Install the VSIX via **Extensions: Install from VSIX** in the target VS Code profile, then **Developer: Reload Window**. Verify exact installed version and existing account/history. If needed, **Cursor: Setup SDK Runtime > Copy install command**, run the generated official SDK install command in the local terminal and reload. The pinned SDK is installed separately, not bundled. **Cursor: Connect Account** only if the intended existing account needs reconnection. Verify read-only model and Control Tower adapter connectivity separately.
4. Chrome: end active browser tasks, disconnect from the popup, and back up the current unpacked directory. Update it from the pinned checkout's complete `chrome-companion/` folder while disabled, or replace it with a new permanent directory and remove only the old companion entry. Never load two copies. Do not load from a VS Code extension directory that may disappear in an update. Check worker bytes:
   ~~~sh
   shasum -a 256 /absolute/path/to/loaded/chrome-companion/worker.js
   ~~~
   Expected `92489263ceed310f8c1610ee7e18bce4777b144f8da6a3476b0365790fc1e3ee`. Chrome's displayed 0.1.1 is not sufficient. In `chrome://extensions`, reload the updated entry (or Load unpacked once from the permanent folder), enable it, and verify actual path. Developer mode/unpacked extensions must be permitted by organizational policy.
5. **Cursor: Configure Chrome Companion > Use existing Chrome / Pair companion**. Paste the locally generated code into the Chrome companion popup, click Pair and verify Connected. Do not copy pairing codes into logs, agent handoffs or source control. Use the intended Chrome profile and VS Code workspace. Use isolated Chrome if organization policy prohibits the companion.
6. **Cursor: Verify Chrome Companion (Synthetic Diagnostic)** in an idle workspace. Verify interaction on the synthetic page; task-created managed tabs close at task end and unrelated tabs are unchanged. Preserve any preexisting user tabs, even if left open in the browser. Verify a second diagnostic and reconnect after a safe reload. Capture only non-sensitive result/cleanup counts, not personal tab contents. Report any leftover task-created tabs as a failure, do not close arbitrary tabs. A synthetic diagnostic is not actual application acceptance.
7. **Cursor: Configure Desktop Permissions** on macOS. Use System Settings > Privacy & Security > Accessibility and Screen Recording / Screen & System Audio Recording. Grant the actual Cursor helper indicated by the extension, then restart it if requested. Verify screenshot capture and safe interaction in a disposable authorized desktop window. Never bypass managed policy or grant permissions to unrelated helpers. Desktop is experimental on macOS; no native desktop claim for Windows/Linux. If unavailable, document exact manual UAT steps and expected results rather than marking it passed.
8. In Control Tower use **Verify Browser and Desktop Testing** and **Configure Exact Candidate Browser Scenario** as appropriate. Verify actual scoped local candidate with synthetic data, assertions and cleanup. Text-only provider connectivity and the companion synthetic diagnostic alone do not prove that the selected tester can automate an application via browser or native desktop. Record separate evidence and use manual UAT if necessary.

## Rollback and release governance

Pause and reconcile active tasks before rollback, reinstall the previous recorded VSIX in the same profile, restore the previous known-good permanent companion folder, reload and pair again. Do not wipe saved sessions, account storage, or target application state. The candidate is intentionally not represented as a released GitHub asset or a Marketplace version. Package/release review and publication follow the project's normal approval procedures. Do not turn off browser/OS/enterprise security controls. For Control Tower setup and adoption see [AI installation and adoption](https://github.com/tj-barry/autonomous-development-control-tower/blob/docs/ai-install-and-adoption/docs/AI_INSTALLATION_AND_ADOPTION.md).
