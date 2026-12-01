import { describe, expect, it } from "vitest";
import { upstreamAntigravityAgentId, upstreamAntigravityConfigId, upstreamAntigravityReferences } from "../../shared/antigravity-references";

describe("stored Antigravity reference read views", () => {
	it("maps every shipped fork preset to the matching upstream mode", () => {
		expect(upstreamAntigravityAgentId("builtin-antigravity")).toBe("builtin-agy");
		for (const [oldId, mode] of [["bypass", "bypass"], ["default", "default"], ["plan", "plan"], ["accept-edits", "approvals"], ["auto", "auto"]]) {
			expect(upstreamAntigravityConfigId(`antigravity-${oldId}`)).toBe(`agy-${mode}-neon-high`);
		}
	});

	it("maps nested task, pane, favorite, default and binary-path references without mutating source state", () => {
		const stored = {
			defaultAgentId: "builtin-antigravity", defaultConfigId: "antigravity-bypass",
			favorites: [{ agentId: "builtin-antigravity", configId: "antigravity-plan" }],
			sessionState: { panes: [{ agentId: "builtin-antigravity", configId: "antigravity-auto" }] },
			agentBinaryPaths: { "builtin-antigravity": "/custom/agy" },
			description: "builtin-antigravity", prompt: "antigravity-plan",
		};
		const raw = JSON.stringify(stored);
		const view = upstreamAntigravityReferences(stored);
		expect(view).toMatchObject({
			defaultAgentId: "builtin-agy", defaultConfigId: "agy-bypass-neon-high",
			favorites: [{ agentId: "builtin-agy", configId: "agy-plan-neon-high" }],
			sessionState: { panes: [{ agentId: "builtin-agy", configId: "agy-auto-neon-high" }] },
			agentBinaryPaths: { "builtin-agy": "/custom/agy" },
			description: "builtin-antigravity", prompt: "antigravity-plan",
		});
		expect(JSON.stringify(stored)).toBe(raw);
	});

	it("keeps canonical references and their object identity intact", () => {
		const value = { agentId: "builtin-agy", configId: "agy-auto-neon-high", nested: [{ agentId: "custom" }] };
		expect(upstreamAntigravityReferences(value)).toBe(value);
	});

	it("lets an already-canonical binary setting win when both spellings were stored", () => {
		for (const paths of [
			{ "builtin-antigravity": "/old/agy", "builtin-agy": "/chosen/agy" },
			{ "builtin-agy": "/chosen/agy", "builtin-antigravity": "/old/agy" },
		]) expect(upstreamAntigravityReferences(paths)).toEqual({ "builtin-agy": "/chosen/agy" });
	});
});
