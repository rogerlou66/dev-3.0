# Upstream merge with explicit inactivity opt-in

## Context

The fork integrates the 48 upstream commits through `97c02f8eb` on top of `aaea1a528`. Existing fork workflows, telemetry/updater removal and default-off automatic retention must survive; upstream adds idle hibernation suggestions with a timed confirmation.

## Investigation

Upstream enables suggestions after 24 hours when the inactivity field is absent, while malformed or corrupt settings can reach loader defaults. New notification/message retention settings also need the existing cleanup opt-in; choosing a retention duration alone must not authorize a daily deletion.

## Decision

Normalize absent, invalid or zero `autoHibernateMinutes` to zero, including both settings loaders and all scheduler and renderer fallbacks. Recheck the saved policy before starting a displayed suggestion countdown, and preserve the host-authorized lifecycle guard before actual hibernation; the suggested 24-hour value is only used when the user explicitly turns the setting on.

Keep automatic history pruning behind `autoCleanupTaskHistory === true`; the explicit, confirmed retention-shortening RPC may still prune immediately. The merge also resolves existing ancestors when comparing missing extra-folder paths, so macOS temporary-directory aliases and project symlinks cannot duplicate internal folders.

## Risks

Files, history and idle agent processes remain until users choose retention or hibernation policies. An explicitly enabled timed suggestion still discards terminal scrollback, so upstream display acknowledgement, activity checks, hold behavior and per-task confirmation protections remain intact.

## Alternatives considered

Upstream default-on inactivity was rejected because installing an update must not silently authorize stopping tasks. Removing hibernation and retention controls would lose useful user-selected behavior; keeping both as explicit opt-ins preserves those capabilities.
