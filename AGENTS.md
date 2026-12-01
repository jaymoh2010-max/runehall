# Agent workflow

## Parallel work

- When another session may be editing the same repository, create a git worktree for the task and move the session there. Never edit the main checkout concurrently.
- Keep the worktree branch focused on one task. Commit there with a descriptive message.

## Branch flow

- `dev` is the integration branch. Do normal work on `dev` or a short-lived branch created from `dev`.
- Push completed, verified work to `dev` on both GitHub and GitLab before promoting anything.
- Never merge or push to `master` automatically. Wait for explicit approval before promoting `dev` to `master`.
- When approval is given, merge `dev` into `master`, re-run the relevant verification, and push both remotes.
- Treat `master` as the promotion branch; `dev` is where normal work lands. If the main checkout is on `master`, switch to `dev` before starting work.

## Finishing work

- When the task is complete and verified, merge the task branch into `dev`, not `master`. Resolve conflicts in the main checkout, then re-run the relevant verification.
- Push `dev` to both remotes: `git push origin dev && git push gitlab dev`.
- Do not leave completed work stranded on an unmerged task branch.
- After a successful merge into `dev`, move the session back to the main checkout and remove the temporary worktree. Delete the merged task branch if it is no longer needed.
- Merge only after verification passes. At minimum run `npm run check` and `npm run smoke`; run `npm run e2e` and `npm run simulate:campaign` when the change touches the UI, socket layer, campaign flow, or rules engine.
- If the main checkout has uncommitted changes from another session, do not discard them. Merge around them or wait for them to be committed.

## Windows line endings

- This repository is stored with LF. A worktree created with `core.autocrlf=true` may check files out as CRLF, causing a noisy repo-wide Prettier failure.
- Normalize only the files you changed with Prettier before running `npm run format:check`; do not rewrite the whole repository just to satisfy line endings.
