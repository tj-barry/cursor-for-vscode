# Disposable demo workspace

This synthetic workspace is preconfigured for the native Cursor SDK sandbox beta. No customer code or credentials are included. Auto and Agent use native execution when all policy checks pass, and Ask uses the read-only staged workspace adapter.

Open `greet.ts` and ask Cursor: "Run `/bin/sh ./greet.test.sh`, fix the failing greeting in greet.ts, and rerun the test until it passes. Do not change the test."

Native edits are written directly to disk. Review the file and VS Code Source Control after the run. The demo test requires only the system shell and grep, no npm install or network.
