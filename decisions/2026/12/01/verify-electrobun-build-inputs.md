# Verify Electrobun build inputs

## Context
Electrobun 1.18.1 ships its CLI bootstrap through npm and its platform binaries as separate release assets. The package lock covers the bootstrap but cannot authenticate those downloads.

## Investigation
The bootstrap accepts existing CLI binaries by path, and the compiled CLI checks for required core files by presence. The macOS release workflow also fetched core directly before patching Mach-O headers for signing.

## Decision
Record archive and extracted-content SHA-256 digests in `scripts/electrobun-pinned.json`. For each upgrade, compare all five platforms against the corresponding Electrobun and Bun GitHub release asset digests before updating pins. Route desktop development, packaging and release builds through the same verification path. Treat the machine-level cache as a source of bytes that must pass verification on reuse.

## Risks
A version bump requires reviewing new digests. The initial pins trust the publisher’s release at the time of review. The published digest and the asset share the same upstream trust boundary. A mismatch must stop packaging, including workflows that can otherwise recover an artifact after a packaging failure.

## Alternatives considered
Patching the npm bootstrap alone leaves the compiled CLI's core download outside the check. Verifying only the first download leaves later builds trusting mutable cache entries.
