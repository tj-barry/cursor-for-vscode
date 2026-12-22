# Release process

The first public candidate is 0.7.0 pre-release. Use the verified personal GitHub account. Marketplace publication is optional and requires a publisher owned by the maintainer. Do not publish private development history, internal project references, account emails, workspace content, credentials, or test screenshots. Review all packaged documentation and manifest labels for public suitability before releasing.

1. Run validation: `npm ci && npm run check && npm test`. CI tests macOS, Windows and Linux; hosted CI is not an interactive GUI certification.
2. Verify `publisher`, `repository`, display name and MIT license in the manifest. Confirm ownership of the publisher in https://marketplace.visualstudio.com/manage if publishing there.
3. Run `npm run package:vsix` with the pinned official VSCE packager. Verify the VSIX contains no `node_modules/@cursor/` files, API keys, test files, local history or developer workspace settings.
4. Install the VSIX on clean VS Code, execute the separate SDK setup flow, authenticate, and test history, read-only review, MCP approvals, skill selection, tab cleanup and scoped usage in a synthetic workspace. A new extension identifier requires one-time setup.
5. Publish the source under the correct GitHub personal account. Create a release with the tested VSIX and a SHA-256 checksum, plus an installation bundle containing that unchanged VSIX, the matching unpacked Chrome companion, the installation guide and checksums. Build the two ZIP assets with Python 3 using `python3 scripts/build-install-bundle.py /path/to/verified.vsix /path/to/release-assets`; update the versioned links in INSTALL.md and README.md before packaging. Make the direct download and instructions prominent in the README and release notes. Use a clean initial commit, not the private development history.
6. Optional: upload the tested VSIX through the verified Marketplace publisher management page or via the official VSCE CLI. The maintainer authenticates directly; do not put a PAT in source, logs, chat or shell history. Use the Marketplace prerelease channel. A real public Marketplace listing remains subject to the store's review and policies.

Release gates: account identity verified; publisher identity verified if publishing to Marketplace; no proprietary SDK bundled; macOS smoke and synthetic browser pass; Windows limitations accurately documented; no live claims for unverified features; explicit user sign-in for credentials and publishing.

## Marketplace release automation

Publisher: `tj-barry` (T.J. Barry Extensions). Extension ID: `tj-barry.workspace-agent`. The Marketplace channel is pre-release; keep the ID unchanged. `marketplace-publish.yml` uses the Marketplace Trusted Publishing policy scoped to this repository, workflow and GitHub environment `marketplace`. No PAT or repository secret is required.

To ship a new version, update the version in `package.json` and both root version fields in `package-lock.json`, update `CHANGELOG.md`, and merge a reviewed PR into protected `main`. A version change on main triggers the publishing workflow; ordinary edits do not publish. You can also run **Actions > Publish Marketplace preview > Run workflow** on main to retry or publish an approved existing revision. The workflow checks all three operating systems, packages and verifies the VSIX, records its checksum, and publishes exactly that artifact. A failure stops publication. Marketplace processing and VS Code update availability may take time. Never bypass protection or upload SDK binaries.

## Public release review

Marketplace publishing is paused pending review. Before enabling it, inspect the actual contents of each public document, manifest, screenshot, source change and generated package. Follow the public repository rules in AGENTS.md. A passing build alone does not authorize distribution.
