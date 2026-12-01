import { describe, expect, it } from "vitest";
import { displayVersion } from "../../shared/display-version";

describe("displayVersion", () => {
	it("appends the build commit's date.time to the upstream version", () => {
		expect(displayVersion("1.65.2", "20261201.1058")).toBe("1.65.2-20261201.1058");
	});

	it("shows the plain version when the build had no git commit to stamp", () => {
		expect(displayVersion("1.65.2", "")).toBe("1.65.2");
	});
});
