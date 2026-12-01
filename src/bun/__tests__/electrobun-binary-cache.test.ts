import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { binaryCacheRoot } from "../../../scripts/electrobun-binary-cache";

describe("binaryCacheRoot", () => {
	it("follows each platform's own cache convention unless DEV3_ELECTROBUN_CACHE_DIR overrides it", () => {
		expect([
			binaryCacheRoot({}, "darwin", "/home/u"),
			binaryCacheRoot({}, "linux", "/home/u"),
			binaryCacheRoot({ XDG_CACHE_HOME: "/xdg" }, "linux", "/home/u"),
			binaryCacheRoot({ LOCALAPPDATA: "/local" }, "win32", "/home/u"),
		]).toEqual([
			join("/home/u", "Library", "Caches", "dev3-electrobun"),
			join("/home/u", ".cache", "dev3-electrobun"),
			join("/xdg", "dev3-electrobun"),
			join("/local", "dev3-electrobun"),
		]);
		// DEV3_ELECTROBUN_CACHE_DIR overrides the platform default.
		expect(binaryCacheRoot({ DEV3_ELECTROBUN_CACHE_DIR: "/elsewhere" }, "darwin", "/home/u")).toBe("/elsewhere");
	});
});
