# Keep foreign setup and proxy presets within their trust boundaries

## Context

A setup command from a trusted checkout can still import files or install packages from its working directory. The experimental Claude cost-saving proxy also shipped its three Default presets with the permission bypass flag.

## Decision

Skip setup in `launchTaskPty` and reject `rerunSetupScript` while the task carries `foreignCode`. Remove the hard bypass flag from the three Default proxy presets, including their stored version 1 configurations.

## Risks

Review environments that depend on setup require a separate trust decision. Upgraded Default presets retain other user arguments, and explicit Bypass presets keep their previous semantics.

## Alternatives considered

Checking setup command text would miss indirect script and package loads. Refreshing all versioned Default fields would also overwrite unrelated edits to the three stored presets.
