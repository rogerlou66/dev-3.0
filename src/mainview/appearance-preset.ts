import { useSyncExternalStore } from "react";
import { parseAppearancePreset, readThemePreference, resolveThemePreference, themeAppearancePreset, type AppearancePreset, type ThemePreference } from "../shared/appearance-preset";
import { api } from "./rpc";
import { APPEARANCE_PRESET_CHANGE_EVENT } from "./appearance-preset-store";
import type { GlobalSettings } from "../shared/types";
import { adoptHostBeigeTone, applyThemeToDocument } from "./theme-bootstrap";
import { setTerminalFontOverride } from "./terminal-font";
import type { BeigeTone } from "../shared/beige-palette";

export type { AppearancePreset };
export { parseAppearancePreset };
const STORAGE_KEY = "dev3-appearance-preset";
const CHANGE_EVENT = APPEARANCE_PRESET_CHANGE_EVENT;
let current: ThemePreference = "dark";
let requestRevision = 0;
let hostRevision = 0;

export function getAppearancePreset(): AppearancePreset { return themeAppearancePreset(current); }
export function getThemePreference(): ThemePreference { return current; }

function subscribe(callback: () => void) {
	window.addEventListener(CHANGE_EVENT, callback);
	return () => window.removeEventListener(CHANGE_EVENT, callback);
}

export function useAppearancePreset(): AppearancePreset {
	return useSyncExternalStore(subscribe, getAppearancePreset, () => "default");
}

function applyPreference(preference: ThemePreference) {
	const preset = themeAppearancePreset(preference);
	current = preference;
	localStorage.setItem("dev3-theme", preference);
	localStorage.setItem(STORAGE_KEY, preset);
	applyThemeToDocument(preference, resolveThemePreference(preference, window.matchMedia("(prefers-color-scheme: dark)").matches));
	setTerminalFontOverride(preset === "cmux" ? { family: "SF Mono", size: 14 } : null);
	window.dispatchEvent(new Event(CHANGE_EVENT));
}

export async function applyThemePreference(preference: ThemePreference, beigeTone?: BeigeTone): Promise<void> {
	const request = ++requestRevision;
	const host = hostRevision;
	await api.request.setTmuxTheme({
		theme: resolveThemePreference(preference, window.matchMedia("(prefers-color-scheme: dark)").matches),
		preference,
		appearancePreset: themeAppearancePreset(preference),
		...(beigeTone ? { beigeTone } : {}),
	});
	if (request === requestRevision && host === hostRevision) applyPreference(preference);
}

export function bootstrapAppearancePreset() {
	const injected = window as Window & { __DEV3_INITIAL_THEME__?: string; __DEV3_INITIAL_APPEARANCE_PRESET__?: string };
	const hasInjected = injected.__DEV3_INITIAL_THEME__ !== undefined || injected.__DEV3_INITIAL_APPEARANCE_PRESET__ !== undefined;
	const preference = readThemePreference(hasInjected
		? { theme: injected.__DEV3_INITIAL_THEME__, appearancePreset: injected.__DEV3_INITIAL_APPEARANCE_PRESET__ }
		: { theme: localStorage.getItem("dev3-theme"), appearancePreset: localStorage.getItem(STORAGE_KEY) });
	applyPreference(preference ?? "dark");
	window.addEventListener("rpc:globalSettingsUpdated", (event) => {
		syncAppearanceSettings((event as CustomEvent<GlobalSettings>).detail);
	});
}

export function syncAppearanceSettings(settings: GlobalSettings) {
	hostRevision++;
	adoptHostBeigeTone(settings);
	applyPreference(readThemePreference(settings) ?? "dark");
}
