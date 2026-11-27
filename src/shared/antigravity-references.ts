const LEGACY_AGENT_ID = "builtin-antigravity";
export const UPSTREAM_ANTIGRAVITY_AGENT_ID = "builtin-agy";

const CONFIG_IDS: Readonly<Record<string, string>> = {
	"antigravity-bypass": "agy-bypass-neon-high",
	"antigravity-default": "agy-default-neon-high",
	"antigravity-plan": "agy-plan-neon-high",
	"antigravity-accept-edits": "agy-approvals-neon-high",
	"antigravity-auto": "agy-auto-neon-high",
};

export function upstreamAntigravityAgentId<T extends string | null | undefined>(value: T): T {
	return (value === LEGACY_AGENT_ID ? UPSTREAM_ANTIGRAVITY_AGENT_ID : value) as T;
}

export function upstreamAntigravityConfigId<T extends string | null | undefined>(value: T): T {
	return (typeof value === "string" ? CONFIG_IDS[value] ?? value : value) as T;
}

/** An in-memory read view: reference fields change, user content and stored bytes do not. */
export function upstreamAntigravityReferences<T>(value: T): T {
	if (Array.isArray(value)) {
		const mapped = value.map(upstreamAntigravityReferences);
		return (mapped.some((item, index) => item !== value[index]) ? mapped : value) as T;
	}
	if (!value || typeof value !== "object") return value;
	let changed = false;
	const mapped: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(value)) {
		const nextKey = upstreamAntigravityAgentId(key);
		const next = typeof item === "string" && /(?:^agentId$|AgentId$)/.test(key)
			? upstreamAntigravityAgentId(item)
			: typeof item === "string" && /(?:^configId$|ConfigId$)/.test(key)
				? upstreamAntigravityConfigId(item)
				: upstreamAntigravityReferences(item);
		if (nextKey !== key || next !== item) changed = true;
		if (!Object.prototype.hasOwnProperty.call(mapped, nextKey) || nextKey === key) {
			Object.defineProperty(mapped, nextKey, { value: next, enumerable: true, writable: true, configurable: true });
		}
	}
	return (changed ? mapped : value) as T;
}
