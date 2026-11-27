# Bound renderer VM test memory

## Context

The upstream renderer test suite now shares a happy-dom realm through Vitest `vmThreads`. Two complete validation attempts stopped without a reliable summary; the final frozen-source run reproduced a fatal Node heap exhaustion around 4 GB after roughly 65 seconds.

## Investigation

Vitest 4.1.6 chooses its default VM recycling threshold as a fraction of physical memory divided by worker count (`getWorkerMemoryLimit`). On this high-memory Mac that threshold exceeds Node's heap limit, so retained VM modules exhaust the worker before it is eligible for recycling; the realm guard cannot unload those module caches.

## Decision

Keep the upstream VM pool and realm guard, and set `vmMemoryLimit: "512MiB"` in `vitest.config.ts`. Vitest recycles workers between files once they reach that bound, preserving the normal suite and its assertions without retries, skipped cases or a larger heap.

## Risks

Recycled workers rebuild their DOM realm and module cache, trading some throughput for bounded memory. A single test file that exceeds the heap still fails normally; this bound only handles accumulation between files.

## Alternatives considered

Raising Node's heap would postpone the same growth and consume more memory alongside other agents. Switching back to the forks pool is a validation fallback, but loses the upstream pool improvement; an explicit recycling bound retains it.
