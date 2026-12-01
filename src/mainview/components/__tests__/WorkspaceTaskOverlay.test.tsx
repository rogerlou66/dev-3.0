import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Project, Task } from "../../../shared/types";
import { I18nProvider } from "../../i18n";
import { __resetBackLayersForTests, closeTopBackLayer } from "../../back-navigation";
import WorkspaceTaskOverlay from "../WorkspaceTaskOverlay";

const getTasks = vi.fn();

vi.mock("../../rpc", () => ({
	api: { request: { getTasks: (params: { projectId: string }) => getTasks(params) } },
}));

vi.mock("../TaskWorkspaceView", () => ({
	default: ({ taskId, dockArtifact }: { taskId: string; dockArtifact?: boolean }) => (
		<div>
			<div data-testid="workspace-view">workspace:{taskId}</div>
			{dockArtifact && <div data-testid="artifact-dock" />}
			<div data-terminal="true" tabIndex={0} contentEditable suppressContentEditableWarning aria-label="terminal">
				<canvas aria-label="terminal content" />
			</div>
		</div>
	),
}));

const project: Project = {
	id: "p1",
	name: "Alpha",
	path: "/tmp/alpha",
	setupScript: "",
	devScript: "",
	cleanupScript: "",
	defaultBaseBranch: "main",
	createdAt: "2026-01-01T00:00:00Z",
};

const task: Task = {
	id: "t1",
	projectId: "p1",
	seq: 7,
	title: "Fix the overlay",
	description: "Fix the overlay",
	status: "in-progress",
	baseBranch: "main",
	worktreePath: "/tmp/wt",
	branchName: "codex/overlay",
	groupId: null,
	variantIndex: null,
	agentId: null,
	configId: null,
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
};

function renderOverlay(overrides?: Partial<React.ComponentProps<typeof WorkspaceTaskOverlay>>) {
	const props: React.ComponentProps<typeof WorkspaceTaskOverlay> = {
		projectId: "p1",
		taskId: "t1",
		tasks: [task],
		projects: [project],
		dispatch: vi.fn(),
		navigate: vi.fn(),
		onRequestClose: vi.fn(),
		onOpenFullPage: vi.fn(),
		onTaskMissing: vi.fn(),
		...overrides,
	};
	return { props, ...render(<I18nProvider><WorkspaceTaskOverlay {...props} /></I18nProvider>) };
}

type Point = [x: number, y: number];

function touch(target: Element, type: string, point: Point, remaining?: Point) {
	const finger = (id: number, [clientX, clientY]: Point) => new Touch({ target, identifier: id, clientX, clientY });
	const changedTouches = [finger(remaining ? 1 : 0, point)];
	const touches = remaining ? [finger(0, remaining)] : [];
	if (type !== "touchend" && type !== "touchcancel") touches.push(...changedTouches);
	const event = new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches, touches });
	target.dispatchEvent(event);
	return event;
}

function swipe(target: Element, start: Point, end: Point) {
	touch(target, "touchstart", start);
	touch(target, "touchmove", end);
	touch(target, "touchend", end);
}

describe("WorkspaceTaskOverlay", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		__resetBackLayersForTests();
		getTasks.mockResolvedValue([task]);
	});

	it("renders cached task context immediately and refreshes the project cache", async () => {
		const dispatch = vi.fn();
		renderOverlay({ dispatch });

		expect(screen.getByRole("dialog", { name: "Alpha / #7 / Fix the overlay" })).toBeInTheDocument();
		expect(screen.getByTestId("workspace-view")).toHaveTextContent("workspace:t1");
		await waitFor(() => expect(dispatch).toHaveBeenCalledWith({ type: "setTasks", projectId: "p1", tasks: [task] }));
		expect(getTasks).toHaveBeenCalledTimes(1);
	});

	it("supports full-page, close, and backdrop dismissal", async () => {
		const onOpenFullPage = vi.fn();
		const onRequestClose = vi.fn();
		renderOverlay({ onOpenFullPage, onRequestClose });

		await userEvent.click(screen.getByRole("button", { name: "Open full page" }));
		expect(onOpenFullPage).toHaveBeenCalledOnce();
		fireEvent.pointerDown(screen.getByRole("dialog"));
		expect(onRequestClose).not.toHaveBeenCalled();
		fireEvent.pointerDown(screen.getByTestId("workspace-task-overlay"));
		expect(onRequestClose).toHaveBeenCalledOnce();
		await userEvent.click(screen.getByRole("button", { name: "Close task workspace" }));
		expect(onRequestClose).toHaveBeenCalledTimes(2);
	});

	it("keeps Escape inside the terminal and closes from outside or Back", () => {
		const onRequestClose = vi.fn();
		renderOverlay({ onRequestClose });
		const terminal = screen.getByLabelText("terminal");
		terminal.focus();
		const terminalTab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
		window.dispatchEvent(terminalTab);
		expect(terminalTab.defaultPrevented).toBe(false);
		fireEvent.keyDown(window, { key: "Escape" });
		expect(onRequestClose).not.toHaveBeenCalled();

		screen.getByRole("button", { name: "Open full page" }).focus();
		fireEvent.keyDown(window, { key: "Escape" });
		expect(onRequestClose).toHaveBeenCalledOnce();
		expect(closeTopBackLayer()).toBe(true);
		expect(onRequestClose).toHaveBeenCalledTimes(2);
	});

	it("reports a task removed during refresh", async () => {
		const onTaskMissing = vi.fn();
		getTasks.mockResolvedValue([]);
		renderOverlay({ onTaskMissing });

		await waitFor(() => expect(onTaskMissing).toHaveBeenCalledOnce());
	});

	describe("swipe to close", () => {
		function renderAt(width = 390) {
			vi.stubGlobal("innerWidth", width);
			const matchMedia = window.matchMedia;
			vi.spyOn(window, "matchMedia").mockImplementation((query) =>
				query === "(max-width: 767px)" ? { ...matchMedia(query), matches: width < 768 } : matchMedia(query));
			return renderOverlay().props;
		}

		afterEach(() => {
			vi.unstubAllGlobals();
			vi.restoreAllMocks();
		});

		it("requests close once on release and keeps the edge swipe out of the terminal", () => {
			const props = renderAt();
			const canvas = screen.getByLabelText("terminal content");
			const paneSwipe = vi.fn();
			canvas.addEventListener("touchmove", paneSwipe, true);

			touch(canvas, "touchstart", [28, 200]);
			const move = touch(canvas, "touchmove", [140, 210]);
			expect(move.defaultPrevented).toBe(true);
			expect(paneSwipe).not.toHaveBeenCalled();
			expect(props.onRequestClose).not.toHaveBeenCalled();
			touch(canvas, "touchend", [140, 210]);
			expect(props.onRequestClose).toHaveBeenCalledOnce();
			expect(props.navigate).not.toHaveBeenCalled();
			expect(props.onOpenFullPage).not.toHaveBeenCalled();
		});

		it("accepts a title-bar swipe away from the edge", () => {
			const props = renderAt();
			swipe(screen.getByRole("heading"), [140, 25], [250, 30]);
			expect(props.onRequestClose).toHaveBeenCalledOnce();
		});

		it.each([
			["middle of the terminal", [125, 200], [260, 201]],
			["left swipe", [35, 200], [3, 200]],
			["vertical scroll", [20, 200], [28, 330]],
		] as const)("leaves a %s to the terminal", (_, start, end) => {
			const props = renderAt();
			const canvas = screen.getByLabelText("terminal content");
			const onMove = vi.fn();
			canvas.addEventListener("touchmove", onMove);
			swipe(canvas, [...start], [...end]);
			expect(onMove).toHaveBeenCalledOnce();
			expect(props.onRequestClose).not.toHaveBeenCalled();
		});

		it("delivers edge taps to the terminal", () => {
			const props = renderAt();
			const canvas = screen.getByLabelText("terminal content");
			const onEnd = vi.fn();
			canvas.addEventListener("touchend", onEnd);
			touch(canvas, "touchstart", [20, 200]);
			touch(canvas, "touchend", [20, 200]);
			expect(onEnd).toHaveBeenCalledOnce();
			expect(props.onRequestClose).not.toHaveBeenCalled();
		});

		it.each([
			["short swipe", 48, "touchend", 48],
			["reversed swipe", 140, "touchend", 28],
			["cancelled swipe", 140, "touchcancel", 140],
		] as const)("keeps the overlay open after a %s", (_, farX, finishType, finishX) => {
			const props = renderAt();
			const canvas = screen.getByLabelText("terminal content");
			touch(canvas, "touchstart", [20, 200]);
			touch(canvas, "touchmove", [farX, 200]);
			touch(canvas, finishType, [finishX, 200]);
			expect(props.onRequestClose).not.toHaveBeenCalled();
		});

		it("abandons a swipe when a second finger touches down", () => {
			const props = renderAt();
			const canvas = screen.getByLabelText("terminal content");
			touch(canvas, "touchstart", [20, 200]);
			touch(canvas, "touchstart", [125, 240], [20, 200]);
			touch(canvas, "touchend", [125, 240], [20, 200]);
			touch(canvas, "touchmove", [140, 200]);
			touch(canvas, "touchend", [140, 200]);
			expect(props.onRequestClose).not.toHaveBeenCalled();
		});

		it("leaves edge swipes on controls and nested dialogs to their owners", () => {
			const props = renderAt();
			const input = document.createElement("input");
			const childDialog = document.createElement("div");
			childDialog.setAttribute("role", "dialog");
			screen.getByTestId("workspace-view").append(input, childDialog);
			swipe(screen.getByRole("button", { name: "Open full page" }), [27, 25], [150, 29]);
			swipe(input, [25, 200], [146, 205]);
			swipe(childDialog, [25, 200], [146, 205]);
			expect(props.onRequestClose).not.toHaveBeenCalled();
		});

		it("keeps the desktop overlay open on an edge swipe", () => {
			const props = renderAt(1024);
			swipe(screen.getByLabelText("terminal content"), [20, 200], [140, 201]);
			expect(props.onRequestClose).not.toHaveBeenCalled();
		});
	});
});
