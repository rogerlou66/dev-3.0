# Upstream integration and retention opt-in

## Context

The fork integrates upstream through `48f18eb42`, including board views, task references, tmux restart notices and lazy artifact ZIPs. Existing fork workflows, telemetry removal and the absence of all updater feeds remain required.

## Investigation

The prior completed merge `9bb6efa80` has the same fork parent (`8d435d219`) and carries upstream through `ab63f116f`; reusing it avoids replaying already resolved conflicts. The worktree cleanup scheduler was opt-in, but inherited app-log compression/pruning and several persistent history/backup rotations still ran automatically.

## Decision

Require the saved `autoCleanupTaskHistory === true` for age/count-based automatic retention of task files, large shared media, old artifact ZIPs, app logs, notification/message histories, sender inboxes, backups and old diagnostic sessions. `src/bun/auto-cleanup-policy.ts` reads that boolean without importing settings or logging, avoiding loader cycles; missing or malformed settings fail closed.

Keep explicit manual prune commands, task teardown and ephemeral runtime resource bounds unchanged. `src/bun/shared-artifacts.ts` retains file-backed download tickets and materializes content-addressed ZIPs on demand so upstream lazy bundling also works with the fork transport.

## Risks

With cleanup disabled, retained files and histories can grow until the user opts in or cleans them manually. File-backed downloads cache the generated payload; backend tests cover standalone HTML, ZIP payloads and missing legacy assets, while UI verification uses a temporary loopback-only instance.

## Alternatives considered

Keeping only the worktree scheduler opt-in would still delete persistent user history automatically. Removing upstream retention and lazy downloads entirely would lose explicit cleanup tools and keep duplicating artifact assets at publish time.
