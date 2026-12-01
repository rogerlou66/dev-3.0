import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { TFunction } from "../../../i18n";
import type { Theme } from "../utils";
import type { DashboardCardStyle } from "../../../../shared/types";
import AppearanceSettingsSection from "../AppearanceSettingsSection";

vi.mock("../../HelpSpot", () => ({ default: () => null }));
vi.mock("../SettingsSection", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("../SettingsEntry", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("../../../terminal-font", () => ({ isTerminalFontAvailable: () => true }));

const t = ((key: string) => key) as TFunction;
function section(theme: Theme, onThemeChange = vi.fn(), card?: { style?: DashboardCardStyle; onChange?: (style: DashboardCardStyle) => void }) {
	return <AppearanceSettingsSection t={t} locale="en" theme={theme} zoomLevel={1}
		beigeTone={{ depth: 0.4, warmth: 0.6 }} onBeigeToneChange={vi.fn()}
		onThemeChange={onThemeChange} onLocaleChange={vi.fn()} onSimplifyModeToggle={vi.fn()}
		dashboardCardStyle={card?.style} onDashboardCardStyleChange={card?.onChange ?? vi.fn()} />;
}

describe("dashboard card style", () => {
	it("marks classic by default and reports each pick", async () => {
		const onChange = vi.fn();
		const user = userEvent.setup();
		const view = render(section("dark", vi.fn(), { onChange }));
		const options = screen.getByTestId("dashboard-card-style-options");
		const button = (name: RegExp) => within(options).getByRole("button", { name });

		expect(button(/settings.dashboardCardStyleClassic /)).toHaveAttribute("aria-pressed", "true");
		for (const [style, name] of [
			["avatar-ring", /settings.dashboardCardStyleAvatarRing /],
			["title-bar", /settings.dashboardCardStyleTitleBar /],
			["classic", /settings.dashboardCardStyleClassic /],
		] as const) {
			await user.click(button(name));
			expect(onChange).toHaveBeenLastCalledWith(style);
			view.rerender(section("dark", vi.fn(), { style, onChange }));
			expect(button(name)).toHaveAttribute("aria-pressed", "true");
		}
	});
});

describe("single theme selector", () => {
	it("selects every theme through one control group, including leaving dark presets", async () => {
		const onThemeChange = vi.fn();
		const user = userEvent.setup();
		const view = render(section("cmux", onThemeChange));
		for (const [theme, name] of [
			["system", /settings.themeSystem /], ["dark", /settings.themeDark /],
			["light", /settings.themeLight /], ["beige", /settings.themeBeige /],
			["clarity", /settings.appearancePresetClarity /], ["cmux", /^cmux /],
		] as const) {
			const button = screen.getByRole("button", { name });
			expect(button).toBeEnabled();
			await user.click(button);
			expect(onThemeChange).toHaveBeenLastCalledWith(theme);
			view.rerender(section(theme, onThemeChange));
			expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
		}
		expect(screen.queryByText("settings.appearancePreset")).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /settings.appearancePresetDefault / })).not.toBeInTheDocument();
	});

	it("keeps the Beige depth and warmth sliders only for Beige", () => {
		const view = render(section("beige"));
		expect(screen.getByRole("slider", { name: "settings.beigeDepth" })).toHaveValue("40");
		expect(screen.getByRole("slider", { name: "settings.beigeWarmth" })).toHaveValue("60");
		view.rerender(section("clarity"));
		expect(screen.queryByRole("slider")).not.toBeInTheDocument();
	});
});
