import { describe, expect, it, vi } from "vitest";
import { createTaskRefLinkProvider } from "../terminal-task-refs";
import type { CellLine } from "../terminal-file-links";

/** Same cell semantics as the file-path provider's fixture: one cell per char, 0 for blanks. */
function makeCellLine(spec: string, cols: number, isWrapped = false): CellLine {
	const codes: number[] = [];
	for (const ch of spec) codes.push(ch.codePointAt(0)!);
	while (codes.length < cols) codes.push(0);
	return {
		isWrapped,
		length: cols,
		getCell: (x) => (x < codes.length ? { getCode: () => codes[x] } : undefined),
	};
}

function makeTerm(rows: Array<{ spec: string; cols: number; isWrapped?: boolean }>) {
	const lines = rows.map((row) => makeCellLine(row.spec, row.cols, row.isWrapped ?? false));
	return { buffer: { active: { getLine: (y: number) => lines[y] } } } as never;
}

function linksOn(provider: ReturnType<typeof createTaskRefLinkProvider>, y: number) {
	let links: Array<{ text: string; range: { start: { x: number }; end: { x: number } }; activate(e: MouseEvent): void }> | undefined;
	provider.provideLinks(y, (result) => {
		links = result as never;
	});
	return links;
}

const TASK_URL = "dev3://task/a21540d6-4890-426f-81c1-41cfc460715e";

describe("createTaskRefLinkProvider", () => {
	it("linkifies <seq:N> and <pr:N> references, and the bare seq:N markdown leaves behind", () => {
		const provider = createTaskRefLinkProvider({
			term: makeTerm([{ spec: "ask <seq:12> about <pr:7>, then seq:9", cols: 80 }]),
			onActivate: vi.fn(),
		});
		const links = linksOn(provider, 0)!;
		expect(links.map((l) => [l.text, l.range.start.x, l.range.end.x])).toEqual([
			["<seq:12>", 4, 11],
			["<pr:7>", 19, 24],
			["seq:9", 32, 36],
		]);
	});

	it("leaves the legacy #N form alone", () => {
		const provider = createTaskRefLinkProvider({
			term: makeTerm([{ spec: "see #115 and task 115", cols: 80 }]),
			onActivate: vi.fn(),
		});
		expect(linksOn(provider, 0)).toBeUndefined();
	});

	it("does not restore dev3 URL protocol links", () => {
		const provider = createTaskRefLinkProvider({ term: makeTerm([{ spec: TASK_URL, cols: 80 }]), onActivate: vi.fn() });
		expect(linksOn(provider, 0)).toBeUndefined();
	});
});
