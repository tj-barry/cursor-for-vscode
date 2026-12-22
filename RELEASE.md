# Release process

The extension is an independent public MIT-licensed preview. Use a verified maintainer account and the existing publisher. Keep the product standalone; only public product documentation and synthetic examples belong in the repository or package.

## Marketplace release

1. Update the version in package.json and both root version fields in package-lock.json, plus CHANGELOG.md. Review source, documentation, icon, manifest, links, dependency changes and pull request metadata against AGENTS.md before merging to protected main.
2. Run Actions > Publish Marketplace preview > Run workflow on main with operation **build**. This runs tests on macOS, Windows and Linux, packages the pre-release using the pinned VSCE tool, verifies the archive inventory against an explicit allowlist, and records its SHA-256. No publication occurs.
3. Download the candidate and inspect the contents of every first-party file, manifest, image and bundled dependency. Confirm the package matches the reviewed source and has no private data or proprietary SDK. Assess security, licensing, and platform limitations. A passing build alone is not release authorization.
4. With explicit maintainer authorization, run the same workflow on unchanged main with operation **publish**, entering the successful build run ID and the independently verified SHA-256. The workflow checks the source revision, workflow identity and exact artifact digest before publishing using the existing Marketplace Trusted Publishing policy. It cannot publish from a push or pull request.
5. Verify the Marketplace version and documentation. Once listed, VS Code can distribute updates normally to users on the pre-release channel.

Publisher: **tj-barry** (T.J. Barry Extensions). Extension ID: **tj-barry.cursor-for-vscode**. The Marketplace channel is pre-release. No PAT or repository secret is required. Never bypass the review or publish a package containing the proprietary Cursor SDK. If any public disclosure is uncertain, stop before publication.

## Manual distribution

Use only the exact verified archive and published checksum. The optional unpacked Chrome companion is inside the VSIX and must be updated separately. See INSTALL.md. Do not distribute older or unreviewed artifacts.

## Runtime validation

CI is not interactive GUI certification. Test the actual installed extension in a trusted synthetic workspace, including SDK setup, sign-in, local history, read-only review, scoped approvals and optional browser companion cleanup. Report only verified platform capabilities.
