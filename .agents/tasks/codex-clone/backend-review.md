# Backend review (plan section A)

Verdict: CHANGES_REQUESTED

## Evidence
- `backend-progress.md` records that no verification ran. Every `execute_pwsh` call failed before starting with "A sandboxed session could not be started". No test, server start, `provider-matrix --help` or `--dry-run` was executed.
- Required verification missing: the new tests (`turnCore`, `catalog`, `responses`, `gatewayStream`, `coder.routes`, `provider-matrix`), the regression suites for existing gateway consumers, `npm test`, and the `/api/v1/coder/health` smoke check. The coder's own list marks them "Unverified".
- My shell calls failed with the same sandbox error. I could not run `git status` or `git diff`. I therefore could not inspect the diff, and the code review for stubs, fake results and leaked secrets is incomplete. This review is not an approval on the code itself.

## Blocker
1. Section A has no passing build or test evidence. A2 changes `src/services/llm/gateway.js`, which every chat consumer uses (`stream_options` retry, new chunk types), and A1 moves logic out of `codic.routes.js`. Neither change is shown to leave existing consumers unchanged. The new tests have never run, so they may fail on mock paths or ESM imports.

## Correction
Get a working shell and run the commands listed in `backend-progress.md`: the two `node --experimental-test-module-mocks --test ...` groups, `node --test scripts/provider-matrix.test.js`, `provider-matrix --help` and `--direct --only groq --dry-run`, `npm.cmd test`, and a server start with a curl to `/api/v1/coder/health`. Record the actual output. Also grep the new code to confirm it never logs `getKey(` results or `process.env` values. Fix any failures, then resubmit for review of the diff.
