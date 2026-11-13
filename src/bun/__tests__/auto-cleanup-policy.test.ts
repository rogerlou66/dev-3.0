import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { automaticCleanupEnabled } from "../auto-cleanup-policy";

let home: string;
let settingsFile: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "dev3-cleanup-policy-"));
	settingsFile = join(home, "settings.json");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("automatic cleanup policy", () => {
	it("defaults off when settings are absent or malformed", () => {
		expect(automaticCleanupEnabled(settingsFile)).toBe(false);
		writeFileSync(settingsFile, "{broken");
		expect(automaticCleanupEnabled(settingsFile)).toBe(false);
	});
	it.each([undefined, false, "true", 1, null])("requires an explicit boolean true instead of %j", (value) => {
		writeFileSync(settingsFile, JSON.stringify({ autoCleanupTaskHistory: value }));
		expect(automaticCleanupEnabled(settingsFile)).toBe(false);
	});
	it("reads the current opt-in and immediately observes a later opt-out", () => {
		writeFileSync(settingsFile, JSON.stringify({ autoCleanupTaskHistory: true }));
		expect(automaticCleanupEnabled(settingsFile)).toBe(true);
		writeFileSync(settingsFile, JSON.stringify({ autoCleanupTaskHistory: false }));
		expect(automaticCleanupEnabled(settingsFile)).toBe(false);
	});
});
