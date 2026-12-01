import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GlobalSettings } from "../../shared/types";

const { setTmuxTheme } = vi.hoisted(() => ({ setTmuxTheme: vi.fn() }));
vi.mock("../rpc", () => ({ api: { request: { setTmuxTheme } } }));

let appearance: typeof import("../appearance-preset");
let fonts: typeof import("../terminal-font");
let eventSpy: ReturnType<typeof vi.spyOn>;
const injected = window as Window & { __DEV3_INITIAL_APPEARANCE_PRESET__?: string; __DEV3_INITIAL_THEME__?: string };

beforeEach(async () => {
	vi.resetModules();
	setTmuxTheme.mockReset().mockResolvedValue(undefined);
	localStorage.clear();
	delete injected.__DEV3_INITIAL_APPEARANCE_PRESET__;
	delete injected.__DEV3_INITIAL_THEME__;
	vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
	eventSpy = vi.spyOn(window, "addEventListener");
	appearance = await import("../appearance-preset");
	fonts = await import("../terminal-font");
	fonts.bootstrapTerminalFont();
});

afterEach(() => {
	for (const [name, listener, options] of eventSpy.mock.calls) window.removeEventListener(name, listener, options);
	delete injected.__DEV3_INITIAL_APPEARANCE_PRESET__;
	delete injected.__DEV3_INITIAL_THEME__;
	vi.restoreAllMocks();
});

describe("unified theme lifecycle", () => {
	it("switches all six themes, mirrors legacy presets and clears the previous palette", async () => {
		appearance.bootstrapAppearancePreset();
		for (const theme of ["system", "dark", "light", "beige", "clarity", "cmux"] as const) {
			await appearance.applyThemePreference(theme);
			const preset = theme === "clarity" || theme === "cmux" ? theme : "default";
			const resolved = theme === "dark" || preset !== "default" ? "dark" : "light";
			expect(appearance.getThemePreference()).toBe(theme);
			expect(localStorage.getItem("dev3-theme")).toBe(theme);
			expect(localStorage.getItem("dev3-appearance-preset")).toBe(preset);
			expect(document.documentElement.dataset).toMatchObject({ theme: resolved, appearancePreset: preset });
			expect(document.documentElement.dataset.palette).toBe(theme === "beige" ? "beige" : undefined);
			expect(setTmuxTheme).toHaveBeenLastCalledWith({ theme: resolved, preference: theme, appearancePreset: preset });
		}
	});

	it("restores the saved custom terminal font after leaving cmux", async () => {
		fonts.applyTerminalFontFamily("FiraCode Nerd Font Mono");
		fonts.applyTerminalFontSize(20);
		await appearance.applyThemePreference("cmux");
		expect(fonts.effectiveTerminalFontSize()).toBe(14);
		expect(fonts.terminalFontStack()).toMatch(/^'SF Mono'/);
		await appearance.applyThemePreference("clarity");
		expect(fonts.effectiveTerminalFontSize()).toBe(19.5);
		expect(fonts.terminalFontStack()).toMatch(/^'FiraCode Nerd Font Mono'/);
		expect(fonts.getTerminalFontSize()).toBe(20);
	});

	it("hydrates old Clarity and cmux settings before terminals are created", () => {
		for (const preset of ["clarity", "cmux"] as const) {
			injected.__DEV3_INITIAL_APPEARANCE_PRESET__ = preset;
			injected.__DEV3_INITIAL_THEME__ = "light";
			appearance.bootstrapAppearancePreset();
			expect(appearance.getThemePreference()).toBe(preset);
			expect(document.documentElement.dataset.theme).toBe("dark");
		}
		expect(setTmuxTheme).not.toHaveBeenCalled();
	});

	it("follows host settings and legacy preset clearing without an echo RPC", () => {
		appearance.bootstrapAppearancePreset();
		appearance.syncAppearanceSettings({ theme: "light", appearancePreset: "cmux" } as GlobalSettings);
		expect(appearance.getThemePreference()).toBe("cmux");
		window.dispatchEvent(new CustomEvent("rpc:globalSettingsUpdated", { detail: { theme: "system", appearancePreset: "default" } }));
		expect(appearance.getThemePreference()).toBe("system");
		expect(document.documentElement.dataset.theme).toBe("light");
		expect(setTmuxTheme).not.toHaveBeenCalled();
	});

	it("keeps the successful theme when a later save fails", async () => {
		await appearance.applyThemePreference("clarity");
		setTmuxTheme.mockRejectedValueOnce(new Error("offline"));
		await expect(appearance.applyThemePreference("light")).rejects.toThrow("offline");
		expect(appearance.getThemePreference()).toBe("clarity");
		expect(localStorage.getItem("dev3-theme")).toBe("clarity");
	});

	it("does not let a delayed save response override a newer host theme", async () => {
		let finish!: () => void;
		setTmuxTheme.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
		const saving = appearance.applyThemePreference("cmux");
		appearance.syncAppearanceSettings({ theme: "beige", appearancePreset: "default" } as GlobalSettings);
		finish();
		await saving;
		expect(appearance.getThemePreference()).toBe("beige");
		expect(document.documentElement.dataset.palette).toBe("beige");
	});
});
