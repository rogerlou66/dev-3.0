import type { ILink, ILinkProvider } from "ghostty-web";
import { findRefsInText } from "../shared/task-refs";
import { covers, createRowScan, getLogicalLines, mapRangeToBuffer, type BufferRange, type RowScan, type ScanTerminal } from "./terminal-file-links";

/** Makes printed task and PR references clickable without registering a URL scheme. */
export interface TaskRefLinkProviderOptions {
	term: ScanTerminal;
	onActivate: (uri: string, event: MouseEvent) => void;
}

export interface TaskRefLinkProvider extends ILinkProvider {
	/** Link ranges for a set of absolute buffer rows — the underline overlay's feed. */
	linksForRows(ys: number[], scan?: RowScan): BufferRange[];
	/** The task reference under cell (y, x) — the touch link sheet's feed. */
	linkAt(y: number, x: number): string | undefined;
}

interface RowLink {
	uri: string;
	segments: BufferRange[];
}

export function createTaskRefLinkProvider(options: TaskRefLinkProviderOptions): TaskRefLinkProvider {
	function computeLinks(y: number, scan = createRowScan(options.term)): RowLink[] {
		const links: RowLink[] = [];
		for (const logical of getLogicalLines(scan.getLine, y, scan.cache)) {
			for (const match of findRefsInText(logical.text)) {
				const segments = mapRangeToBuffer(logical.rows, match.start, match.end - 1);
				if (segments.length > 0) links.push({ uri: match.raw, segments });
			}
		}
		return links;
	}

	return {
		provideLinks(y, callback) {
			try {
				// One ILink per row segment: ghostty hit-tests a multi-row range as
				// whole rows, which would claim a split window's other pane.
				const links: ILink[] = computeLinks(y).flatMap(({ uri, segments }) =>
					segments.map((range) => ({
						text: uri,
						range,
						activate: (event: MouseEvent) => {
							if (event.ctrlKey || event.metaKey) options.onActivate(uri, event);
						},
					})),
				);
				callback(links.length > 0 ? links : undefined);
			} catch {
				callback(undefined);
			}
		},
		linksForRows(ys, scan = createRowScan(options.term)) {
			const ranges: BufferRange[] = [];
			const seen = new Set<string>();
			for (const y of ys) {
				try {
					for (const { segments } of computeLinks(y, scan)) {
						for (const range of segments) {
							const key = `${range.start.y}:${range.start.x}:${range.end.x}`;
							if (seen.has(key)) continue;
							seen.add(key);
							ranges.push(range);
						}
					}
				} catch {
					// skip unreadable rows
				}
			}
			return ranges;
		},
		linkAt(y, x) {
			try {
				return computeLinks(y).find(({ segments }) => segments.some((range) => covers(range, y, x)))?.uri;
			} catch {
				return undefined;
			}
		},
		dispose() {},
	};
}
