Short: bun run build:prod builds stable again

`bun run build:prod` passes `--env=stable` to Electrobun again; the upstream merge had brought back `--channel prod`, a flag Electrobun ignores, so the script silently built the dev channel and produced no release artifacts.
