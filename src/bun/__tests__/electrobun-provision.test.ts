import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { electrobunTarget, provisionArtifact, verifyArchive } from "../../../scripts/provision-electrobun";
import pins from "../../../scripts/electrobun-pinned.json";
import { testScopedPath } from "../../../test-scoped-path";

const root = resolve(__dirname, "../../..");

describe("verified Electrobun build inputs", () => {
	it("rejects altered archive bytes against the reviewed digest", () => {
		const bytes = Buffer.from("release asset");
		const digest = createHash("sha256").update(bytes).digest("hex");
		expect(() => verifyArchive(bytes, digest)).not.toThrow();
		expect(() => verifyArchive(Buffer.from("altered asset"), digest)).toThrow();
	});

	it("repairs a changed live binary from verified cache bytes", async () => {
		const dir = testScopedPath("verified-cache");
		mkdirSync(dir, { recursive: true });
		const live = join(dir, "live");
		const cache = join(dir, "cache");
		writeFileSync(live, "changed");
		writeFileSync(cache, "reviewed");
		const digest = createHash("sha256").update("reviewed").digest("hex");
		await provisionArtifact({ live, cache, digest, url: "https://example.invalid/", archive: digest });
		expect(readFileSync(live, "utf8")).toBe("reviewed");
	});

	it("rejects changed cache and download bytes before replacing the live file", async () => {
		const dir = testScopedPath("mismatch");
		mkdirSync(dir, { recursive: true });
		const live = join(dir, "live");
		const cache = join(dir, "cache");
		writeFileSync(live, "existing");
		writeFileSync(cache, "changed");
		const digest = createHash("sha256").update("reviewed").digest("hex");
		const download = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("unexpected archive"));
		try {
			await expect(provisionArtifact({ live, cache, digest, url: "https://example.invalid/", archive: digest })).rejects.toThrow(/sha-?256/i);
			expect(download).toHaveBeenCalledOnce();
			expect(readFileSync(live, "utf8")).toBe("existing");
		} finally {
			download.mockRestore();
		}
	});

	it.each([
		["darwin", "arm64", "darwin-arm64"],
		["darwin", "x64", "darwin-x64"],
		["linux", "arm64", "linux-arm64"],
		["linux", "x64", "linux-x64"],
		["win32", "x64", "win-x64"],
		["win32", "arm64", "win-x64"],
	] as const)("selects reviewed assets for %s-%s", (os, arch, key) => {
		expect(electrobunTarget(os, arch)).toBe(key);
		const { cli, core, bun } = pins.targets[key];
		for (const digest of [cli.archive, cli.binary, core.archive, core.tree, bun.archive, bun.binary]) {
			expect(digest).toMatch(/^[0-9a-f]{64}$/);
		}
	});

	it("refuses targets without reviewed assets", () => {
		expect(() => electrobunTarget("linux", "ia32")).toThrow();
	});

	it("prepares verified macOS inputs before signing credentials are imported", () => {
		const workflow = readFileSync(resolve(root, ".github/workflows/release-build-macos.yml"), "utf8");
		const verify = workflow.indexOf("bun scripts/provision-electrobun.ts");
		expect(verify).toBeGreaterThan(0);
		expect(verify).toBeLessThan(workflow.indexOf("Import code signing certificate"));
		expect(workflow).not.toContain("electrobun-core-darwin-");
	});

	it.each(["macos", "linux"])("stops %s release artifact recovery on provisioning failure", (os) => {
		const workflow = readFileSync(resolve(root, `.github/workflows/release-build-${os}.yml`), "utf8");
		expect(workflow).toContain('if [ "$status" -eq 78 ]; then exit "$status"; fi');
	});
});
