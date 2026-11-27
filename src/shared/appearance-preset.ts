export type AppearancePreset = "default" | "cmux" | "clarity";
export type ThemePreference = "system" | "dark" | "light" | "beige" | "clarity" | "cmux";
export type ResolvedTheme = "dark" | "light";

export function parseThemePreference(value: unknown): ThemePreference | undefined {
	return value === "system" || value === "dark" || value === "light" || value === "beige"
		|| value === "clarity" || value === "cmux" ? value : undefined;
}

export function parseAppearancePreset(value: unknown): AppearancePreset {
	return value === "cmux" || value === "clarity" ? value : "default";
}

/** Presets that pin the UI (and tmux) to the dark theme. */
export function presetForcesDark(preset: AppearancePreset | undefined): boolean {
	return preset === "cmux" || preset === "clarity";
}

export function themeAppearancePreset(theme: ThemePreference | undefined): AppearancePreset {
	return theme === "cmux" || theme === "clarity" ? theme : "default";
}

/** The legacy field wins when an older build selects or clears a preset. */
export function readThemePreference(settings: { theme?: unknown; appearancePreset?: unknown }): ThemePreference | undefined {
	const preset = parseAppearancePreset(settings.appearancePreset);
	if (preset !== "default") return preset;
	const theme = parseThemePreference(settings.theme);
	return settings.appearancePreset === "default" && themeAppearancePreset(theme) !== "default" ? "dark" : theme;
}

export function resolveThemePreference(theme: ThemePreference, prefersDark: boolean): ResolvedTheme {
	return theme === "system" ? prefersDark ? "dark" : "light"
		: theme === "light" || theme === "beige" ? "light" : "dark";
}
