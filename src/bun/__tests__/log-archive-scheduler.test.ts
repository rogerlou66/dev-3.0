import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { enabled, archive } = vi.hoisted(() => ({ enabled: vi.fn(() => false), archive: vi.fn(async () => ({ archived: 0, failed: 0 })) }));
vi.mock("../auto-cleanup-policy", () => ({ automaticCleanupEnabled: enabled }));
vi.mock("../log-archive", () => ({ archiveOldLogs: archive }));
vi.mock("../logger", () => ({ createLogger: () => ({ info: vi.fn() }) }));

import { startLogArchiveScheduler, stopLogArchiveScheduler } from "../log-archive-scheduler";

beforeEach(() => {
	vi.useFakeTimers();
	enabled.mockReturnValue(false);
	archive.mockClear();
});
afterEach(() => { stopLogArchiveScheduler(); vi.useRealTimers(); });

describe("automatic log archiving", () => {
	it("leaves old log files alone by default, including daily checks", async () => {
		startLogArchiveScheduler();
		await vi.advanceTimersByTimeAsync(25 * 60 * 60_000);
		expect(archive).not.toHaveBeenCalled();
	});
	it("archives only while the saved cleanup opt-in is enabled", async () => {
		enabled.mockReturnValue(true);
		startLogArchiveScheduler();
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect(archive).toHaveBeenCalledTimes(1);
		enabled.mockReturnValue(false);
		await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
		expect(archive).toHaveBeenCalledTimes(1);
	});
});
