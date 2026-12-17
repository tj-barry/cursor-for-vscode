# Security and privacy

This is an experimental independent VS Code extension, not a security-certified agent runtime. Use only trusted workspaces, authorized accounts, applications, and repositories. Review code changes and terminal results. Do not rely on the extension as a complete data-loss-prevention or sandboxing control.

- Browser authentication uses the provider's SDK; API keys stay in VS Code SecretStorage and are not passed through the shell environment.
- Model requests send relevant prompts and code to Cursor. Provider and organization policies apply. The optional local chat history stores prompts and replies on this device, in VS Code extension storage, scoped to account profile and workspace. Delete a saved conversation from the History menu. Disconnecting a profile removes its key, not previously saved chat files. History is not encrypted by this extension; use OS account and disk encryption, and avoid sensitive prompts.
- MCP connections are explicitly selected HTTP endpoints; remote tools may disclose data or change remote resources, and their responses are untrusted. Never connect an untrusted MCP server. No stdio commands, OAuth or credential entry are enabled in this preview.
- Skills are explicitly selected local documents; they do not grant new capabilities or execute downloaded code automatically.
- Parallel review uses at most two read-only reviewers per user turn, and incurs separate provider usage.
- Full access affects the extension's scope-based approvals; operating-system, organizational, application and provider permission checks still apply. Chrome companion controls only managed tabs.
- Native macOS/Linux sandbox capability is experimental; Windows native execution/desktop support remains unavailable pending validation.

For security reports, use the repository's private vulnerability reporting feature when enabled. Do not post credentials, customer data, chat logs or reproducible secrets in public issues.
