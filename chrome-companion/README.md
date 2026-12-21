# Chrome companion

[Cursor for VS Code](../README.md) · [Installation](../INSTALL.md) · [Control Tower upgrade](../CONTROL_TOWER_UPGRADE.md) · [Security](../SECURITY.md)

The optional unpacked Chrome extension lets the VS Code extension operate authorized managed tabs in an existing Chrome profile. It is not needed for isolated Chrome. Existing browser sessions may contain signed-in websites, so use isolated Chrome for disposable or synthetic test data whenever possible.

## Install or upgrade

1. Obtain the companion folder from the intended verified installation bundle or pinned Control Tower source revision. Keep it in a permanent folder outside the application repository.
2. Open `chrome://extensions`. If permitted by your organization, enable Developer mode and choose **Load unpacked**. Select the companion folder.
3. In VS Code run **Cursor: Configure Chrome Companion > Use existing Chrome / Pair companion**. Paste the generated pairing code into the companion popup and choose **Pair**. Do not share or log pairing codes.
4. Run **Cursor: Verify Chrome Companion (Synthetic Diagnostic)** from an idle workspace. Confirm task-created managed tabs are removed and unrelated tabs remain unchanged.
5. For upgrades, pause active browser tasks, disconnect, update the complete unpacked folder, reload the existing Chrome entry, and re-pair. Do not load a second copy.

The Control Tower upgrade guide specifies the validated companion worker checksum; the displayed manifest version alone does not identify the corrected worker. A VSIX upgrade does not automatically replace the independently loaded companion.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Not connected | Intended Chrome and VS Code profiles, worker path, running extension and locally generated pairing code |
| Developer mode unavailable | Organization policy; use isolated Chrome if approved instead |
| Tab cleanup failure | Preserve unrelated and preexisting tabs; verify the pinned worker and run the synthetic diagnostic again |
| Cannot test the real application | Verify the actual disposable app environment, test authentication and acceptance scenario; companion connectivity alone is insufficient |

Desktop capture uses a separate macOS helper and operating-system permissions, not the Chrome companion.
