import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = resolve(__dirname, "../../..");
const scripts = JSON.parse(readFileSync(join(REPO, "package.json"), "utf-8")).scripts as Record<string, string>;

// Electrobun picks its channel only from `--env=<channel>`; an unknown flag falls back to `dev` with exit 0.
describe("package.json electrobun builds name their channel with --env", () => {
	it("build:prod builds the stable channel", () => {
		expect(scripts["build:prod"]).toMatch(/scripts\/electrobun\.ts build --env=stable$/);
	});

	it("no script passes --channel, which electrobun silently ignores", () => {
		const offenders = Object.entries(scripts).filter(([, command]) => /electrobun\.ts build\b.*--channel\b/.test(command));
		expect(offenders).toEqual([]);
	});
});
