#!/bin/sh
# Intentionally demands a new greeting so the agent can run, fix and rerun.
set -eu
if grep -Fx 'export const greeting = "hello from native Cursor";' greet.ts >/dev/null; then
  printf '%s\n' 'PASS: greeting matches expected value'
else
  printf '%s\n' 'FAIL: expected hello from native Cursor'
  exit 1
fi
