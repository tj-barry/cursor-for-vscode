# Release process

The first public candidate is 0.7.0 pre-release. Use the verified personal GitHub account and a Marketplace publisher owned by the maintainer. Do not publish private development Git history, account emails, workspace content, credentials, or test screenshots.

1. Run validation: `npm ci && npm run check && npm test`. CI tests macOS, Windows and Linux; hosted CI is not an interactive GUI certification.
2. Verify `publisher`, `repository`, display name and MIT license in the manifest. Confirm ownership of the publisher in https://marketplace.visualstudio.com/manage.
3. Run `npm run package:vsix` with the pinned official VSCE packager. Verify the VSIX contains no `node_modules/@cursor/` files, API keys, test files, local history or developer workspace settings.
4. Install the VSIX on clean VS Code, execute the separate SDK setup flow, authenticate, and test history, read-only review, MCP approvals, skill selection, tab cleanup and scoped usage in a synthetic workspace. A new extension identifier requires one-time setup.
5. Publish the source under the correct GitHub personal account. Create a release with the tested VSIX and a SHA-256 checksum. Use a clean initial commit, not the private development history.
6. Upload the tested VSIX through the verified Marketplace publisher management page or via the official VSCE CLI. The maintainer authenticates directly; do not put a PAT in source, logs, chat or shell history. Use the Marketplace prerelease channel. A real public Marketplace listing remains subject to the store's review and policies.

Release gates: account and publisher identity verified; no proprietary SDK bundled; macOS smoke and synthetic browser pass; Windows limitations accurately documented; no live claims for unverified features; explicit user sign-in for credentials and publishing.
