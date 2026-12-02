import { Children, Fragment, useState, useRef, useEffect, useLayoutEffect, type Dispatch } from "react";
import { toast } from "../toast";
import { createPortal } from "react-dom";
import type { CodingAgent, DashboardCardStyle, DevServerSummary, Epic, PortInfo, Project, ResourceUsage, Task, TaskPRBadgeInfo, TaskStatus } from "../../shared/types";
import { ACTIVE_STATUSES, DEFAULT_DASHBOARD_CARD_STYLE, DEFAULT_PRIORITY, getAllowedTransitions, getPreparingStageProgress, getTaskOverview, getTaskTitle, isCoordinatorTask, isTaskAgentless, isTaskDisconnected, projectDisplayName } from "../../shared/types";
import { earlierPullRequests } from "../../shared/task-pull-requests";
import { getTaskOpenMode, type AppAction, type Route } from "../state";
import { api } from "../rpc";
import { confirm } from "../confirm";
import { useLocale, useT } from "../i18n";
import { createProjectLabel } from "../utils/createProjectLabel";
import { formatBytes } from "../utils/formatBytes";
import { isKnownPreparationFailure, preparationBannerText } from "../utils/preparationFailureMessage";
import { formatCountdown } from "../../shared/duration";
import { useStatusColors } from "../hooks/useStatusColors";
import { useTerminalPreview } from "../hooks/useTerminalPreview";
import { useIsTruncated } from "../hooks/useIsTruncated";
import { useShedOnOverflow } from "../hooks/useShedOnOverflow";
import { useLiveSessionStats } from "../hooks/useLiveSessionStats";
import { launchConfigDrift } from "../../shared/session-stats";
import { agentKey } from "../../shared/agent-adapters/families";
import LabelChip from "./LabelChip";
import LabelPicker from "./LabelPicker";
import PriorityBadge from "./PriorityBadge";
import VariantDots from "./VariantDots";
import LineageCluster from "./LineageCluster";
import { DependencyBlockedIcon, StartAfterCompletedIcon, StartAfterMergedIcon } from "./LineageIcons";
import { formatDependencyRefs, type DependencySummary } from "../../shared/task-dependencies";
import { COORDINATOR_CARD_HALO, TaskRoleBand, taskRole } from "./TaskRoleBand";
import EpicChip from "./EpicChip";
import { useEpics } from "../hooks/useEpics";
import type { CardLineage } from "../utils/taskLineage";
import NativeBackendMark from "./NativeBackendMark";
import ForeignCodeMark from "./ForeignCodeMark";
import CompletionOfferMark from "./CompletionOfferMark";
import OpenInMenu from "./OpenInMenu";
import TerminalPreviewPopover from "./TerminalPreviewPopover";
import { moveTaskToStatus } from "../utils/moveTaskToStatus";
import { reviewedPrLink } from "../utils/taskPrBadge";
import TaskDetailModal from "./TaskDetailModal";
import PipelineDropdown, { PipelineMenuAction } from "./PipelineDropdown";
import { OpenInIcon, PlayIcon, SendLaterIcon, WatchIcon, WatchingIcon } from "./TaskIcons";
import TaskCardRail from "./TaskCardRail";
import TaskBlockAction from "./TaskBlockAction";
import { isTaskBlocked } from "../../shared/task-blocking";
import { LiveTaskAgeStamps, type AgeStampsFit } from "./TaskAgeStamps";
import StatusMenuPortal from "./StatusMenuPortal";
import { useStatusMenu } from "../hooks/useStatusMenu";
import { useContextMenu } from "../hooks/useContextMenu";
import TaskContextMenu from "./TaskContextMenu";
import { useNarrowViewport } from "../hooks/useNarrowViewport";
import { useIsControlHidden } from "../hooks/useIsControlHidden";
import { useMobile } from "../hooks/useMobile";
import { CAROUSEL_MAX_WIDTH } from "./MobileBoardCarousel";
import ScheduleMessageModal from "./ScheduleMessageModal";
import ScheduledMessagesChip from "./ScheduledMessagesChip";
import AgentLauncherBadge from "./AgentLauncherBadge";
import { taskCardAgent } from "../utils/taskCardAgent";
import { PREPARING_STAGE_LABELS } from "./TaskPreparingView";
import Tooltip from "./Tooltip";
import TaskShutdownOverlay from "./TaskShutdownOverlay";
import TaskPrBadges from "./TaskPrBadges";
import ReviewedPrLink from "./ReviewedPrLink";
import PipelineRing, { CompleteCheckIcon } from "./PipelineRing";
import { PIPELINE_STAGES, getPipelineIndex, isSideBranch } from "./StatusPipeline";

const SUMMARY_PREVIEW_WIDTH = 360;
const SUMMARY_PREVIEW_HEIGHT = 190;
const SUMMARY_PREVIEW_PAD = 8;
const SUMMARY_PREVIEW_DELAY = 300;

function compactSummaryEnabled(): boolean {
	if (typeof window === "undefined") return true;
	const coarse = window.matchMedia?.("(hover: none), (pointer: coarse)")?.matches ?? false;
	return !coarse && window.innerWidth >= CAROUSEL_MAX_WIDTH;
}

function compactSummaryPosition(anchor: DOMRect) {
	let left = anchor.right + SUMMARY_PREVIEW_PAD;
	let top = anchor.top;
	if (left + SUMMARY_PREVIEW_WIDTH > window.innerWidth - SUMMARY_PREVIEW_PAD) {
		left = anchor.left - SUMMARY_PREVIEW_WIDTH - SUMMARY_PREVIEW_PAD;
	}
	if (left < SUMMARY_PREVIEW_PAD) left = SUMMARY_PREVIEW_PAD;
	if (top + SUMMARY_PREVIEW_HEIGHT > window.innerHeight - SUMMARY_PREVIEW_PAD) {
		top = window.innerHeight - SUMMARY_PREVIEW_HEIGHT - SUMMARY_PREVIEW_PAD;
	}
	return { left, top: Math.max(SUMMARY_PREVIEW_PAD, top) };
}

/** Deferred-time glyph for the scheduled-launch countdown badge. */
function ClockIcon({ className }: { className?: string }) {
	return (
		<svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
			<circle cx="12" cy="12" r="9" />
			<path d="M12 7v5l3 2" />
		</svg>
	);
}

interface WorkspaceTaskCardProps {
	task: Task;
	project: Project;
	dispatch: Dispatch<AppAction>;
	navigate: (route: Route) => void;
	agents: CodingAgent[];
	onLaunchVariants: (task: Task, targetStatus: TaskStatus) => void;
	onAddAttempts: (task: Task) => void;
	onDragStart: (taskId: string) => void;
	resourceUsage?: ResourceUsage;
	bellCount?: number;
	/** Accumulated attention reasons (from `dev3 attention`), shown in the hover preview. */
	bellReasons?: string[];
	ports?: PortInfo[];
	devServer?: DevServerSummary;
	isActiveInSplit?: boolean;
	isMoving?: boolean;
	onSetMoving?: (taskId: string, isMoving: boolean) => void;
	siblingMap?: Map<string, Task[]>;
	prInfo?: TaskPRBadgeInfo;
	/** Opens the selected task's diff at its first unresolved review thread. */
	onOpenUnresolvedComments?: (task: Task) => void;
	/** Reopens the New Task popup on a draft card instead of the detail modal. */
	onEditDraft?: (task: Task) => void;
	/** Opens an active task in a host-owned workspace surface instead of navigating. */
	onOpenWorkspaceTask?: (task: Task, project: Project, trigger: HTMLElement | null) => void;
	/** Jira-like board density: keep identity, title, lifecycle, and the To Do run action. */
	compact?: boolean;
	/** Global Kanban card: a fixed three-row layout. Per-project boards keep plain `compact`. */
	threeRow?: boolean;
	/** How a `threeRow` card is drawn — the user's Dashboard card style setting. */
	cardStyle?: DashboardCardStyle;
	/**
	 * Name the card's project on the card. Identity, not an action: plain text, no
	 * focus, no menu row, and it spends none of the card's action slots. Set only
	 * where more than one project shares a board (the unified space board).
	 */
	showProjectMark?: boolean;
	/** Where the task came from and what it created — see LineageCluster. */
	lineage?: CardLineage;
	/** The tasks this one depends on, resolved against its board; absent when it has none. */
	dependency?: DependencySummary;
	/** Filter the board to an epic; without it the epic chip is plain text. */
	onFilterByEpic?: (epic: Epic) => void;
}

function WorkspaceTaskCard({ task, project, dispatch, navigate, agents, onLaunchVariants, onAddAttempts, onDragStart: onDragStartProp, resourceUsage, bellCount = 0, bellReasons, ports, devServer, isActiveInSplit = false, isMoving: isMovingProp = false, onSetMoving, siblingMap, prInfo, onOpenUnresolvedComments, onEditDraft, onOpenWorkspaceTask, compact = false, threeRow = false, cardStyle = DEFAULT_DASHBOARD_CARD_STYLE, showProjectMark = false, lineage, dependency, onFilterByEpic }: WorkspaceTaskCardProps) {
	const { byId: epicsById } = useEpics();
	const epic = task.epicId ? epicsById.get(task.epicId) : undefined;
	const t = useT();
	const statusColors = useStatusColors();
	const narrow = useNarrowViewport(CAROUSEL_MAX_WIDTH);
	const isMobile = useMobile();
	// The "spawn-variant" control (§5.10) hides only creation; existing variants stay usable.
	const spawnVariantHidden = useIsControlHidden("spawn-variant");
	const [moving, setMoving] = useState(false);
	const [quickCompleting, setQuickCompleting] = useState(false);
	const [quickCancelling, setQuickCancelling] = useState(false);
	const [cancellingPreparation, setCancellingPreparation] = useState(false);
	const statusMenu = useStatusMenu(narrow);
	const { open: menuOpen, setOpen: setMenuOpen } = statusMenu;
	const [detailOpen, setDetailOpen] = useState(false);
	const [pickerOpen, setPickerOpen] = useState(false);
	const pickerAnchorRef = useRef<HTMLButtonElement>(null);
	/** Mobile has no "+ Add label" button, so the picker anchors to the chip row. */
	const labelRowRef = useRef<HTMLDivElement>(null);

	const groupMembers = task.groupId && siblingMap
		? (siblingMap.get(task.groupId) ?? [])
		: [];

	const preview = useTerminalPreview();
	const cardRef = useRef<HTMLDivElement>(null);
	const suppressOpenUntilRef = useRef(0);
	const summaryPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [summaryPreviewPos, setSummaryPreviewPos] = useState<{ left: number; top: number } | null>(null);
	const latestUpdate = getTaskOverview(task) ?? (bellReasons?.length ? bellReasons[bellReasons.length - 1] : null);

	function closeSummaryPreview() {
		if (summaryPreviewTimerRef.current) clearTimeout(summaryPreviewTimerRef.current);
		summaryPreviewTimerRef.current = null;
		setSummaryPreviewPos(null);
	}

	useEffect(() => () => {
		if (summaryPreviewTimerRef.current) clearTimeout(summaryPreviewTimerRef.current);
	}, []);

	// Ports popover state
	const [portsPopoverOpen, setPortsPopoverOpen] = useState(false);
	const [portsPopoverPos, setPortsPopoverPos] = useState({ top: 0, left: 0 });
	const [portsPopoverVisible, setPortsPopoverVisible] = useState(false);
	const portsPopoverRef = useRef<HTMLDivElement>(null);
	const portsAnchorRef = useRef<HTMLButtonElement>(null);

	// "Open in..." menu, opened from the action strip. Right-click opens the full
	// task menu instead (`contextMenu`).
	const [ctxMenuOpen, setCtxMenuOpen] = useState(false);
	const [ctxMenuPos, setCtxMenuPos] = useState({ top: 0, left: 0 });
	const contextMenu = useContextMenu(task.shuttingDown);

	const isPreparing = task.preparing === true;
	// Transient teardown window pushed by the server while completing/cancelling
	// (destroy session → cleanup script → remove worktree). Unlike `preparing`,
	// the card is NOT openable — the worktree/session are being destroyed.
	const isShuttingDown = task.shuttingDown === true;
	const isDisabled = moving || isMovingProp || isPreparing || cancellingPreparation || isShuttingDown;
	const isTodo = task.status === "todo";
	// An unfinished draft: not runnable, and a click reopens the New Task popup.
	const isDraft = task.draft === true;
	// Parked: agent, terminal and dev server killed, worktree intact. The card is
	// inert (no drag, no column change) but still opens, and still cancels.
	const isHibernated = task.hibernated === true;
	// Its session died with the app (force quit, reboot). Nothing was lost, but
	// nothing is running either — the card must not pass for live work.
	const isDisconnected = isTaskDisconnected(task);
	const isAgentless = isTaskAgentless(task);
	const isCoordinator = isCoordinatorTask(task);
	const role = taskRole(task);
	const isCancelled = task.status === "cancelled";
	const blocked = isTaskBlocked(task);
	const needsInput = !blocked && task.status === "user-questions";
	const isActive = ACTIVE_STATUSES.includes(task.status);
	const isCompleting = (moving || isMovingProp) && (task.status === "completed" || task.status === "cancelled");
	const color = statusColors[blocked ? "blocked" : task.status];

	// Deferred launch ("Start in…") — countdown badge with Start now / Cancel.
	// Only meaningful on todo cards; the field vanishes when the launch fires.
	const sched = isTodo ? task.scheduledLaunch : null;
	const [schedPopoverOpen, setSchedPopoverOpen] = useState(false);
	const [, setSchedTick] = useState(0);
	useEffect(() => {
		if (!sched) return;
		// Re-render every 30s so the countdown stays fresh without a per-second tick.
		const id = setInterval(() => setSchedTick((n) => n + 1), 30_000);
		return () => clearInterval(id);
	}, [sched?.at]);

	async function handleCancelSchedule(e: React.MouseEvent) {
		e.stopPropagation();
		setSchedPopoverOpen(false);
		try {
			const updated = await api.request.cancelScheduledLaunch({ taskId: task.id, projectId: project.id });
			dispatch({ type: "updateTask", task: updated });
		} catch (err) {
			toast.error(t("task.scheduleCancelFailed", { error: String(err) }), { taskId: task.id });
		}
	}

	// "Start after" — a todo task waiting on another one; same slot, same popover as "Start in".
	const launchAfter = isTodo ? task.launchAfter : null;
	const [afterPopoverOpen, setAfterPopoverOpen] = useState(false);

	async function handleStartAfterNow(e: React.MouseEvent) {
		e.stopPropagation();
		setAfterPopoverOpen(false);
		try {
			await api.request.startTaskLaunchAfterNow({ taskId: task.id, projectId: project.id });
		} catch (err) {
			toast.error(t("launch.failedLaunch", { error: String(err) }), { taskId: task.id });
		}
	}

	async function handleRemoveStartAfter(e: React.MouseEvent) {
		e.stopPropagation();
		setAfterPopoverOpen(false);
		try {
			const updated = await api.request.clearTaskLaunchAfter({ taskId: task.id, projectId: project.id });
			dispatch({ type: "updateTask", task: updated });
		} catch (err) {
			toast.error(t("task.startAfterRemoveFailed", { error: String(err) }), { taskId: task.id });
		}
	}

	// Scheduled messages ("Send later") — a queue on a live-agent task; the chip
	// shares the deferred-timer slot with `scheduledLaunch` (never coexist: todo
	// vs live). Rendering + queue controls live in ScheduledMessagesChip.
	const hasLiveAgent = isActive && !!task.worktreePath;
	const [scheduleMsgOpen, setScheduleMsgOpen] = useState(false);

	async function handleSetPriority(priority: Task["priority"]) {
		if (!priority) return;
		try {
			// Group-wide: the RPC returns every changed task in the variant group.
			const changed = await api.request.setTaskPriority({ taskId: task.id, projectId: project.id, priority });
			for (const t of changed) dispatch({ type: "updateTask", task: t });
		} catch (err) {
			toast.error(t("priority.failedSet", { error: String(err) }), { taskId: task.id });
		}
	}

	async function handleStartScheduledNow(e: React.MouseEvent) {
		e.stopPropagation();
		setSchedPopoverOpen(false);
		try {
			// Spawned/updated tasks arrive via the taskUpdated push broadcast;
			// no local dispatch needed beyond kicking off the RPC.
			await api.request.startScheduledLaunchNow({ taskId: task.id, projectId: project.id });
		} catch (err) {
			toast.error(t("launch.failedLaunch", { error: String(err) }), { taskId: task.id });
		}
	}

	// Ports popover: click outside to close
	useEffect(() => {
		if (!portsPopoverOpen) return;
		function handleClick(e: MouseEvent) {
			if (
				portsPopoverRef.current &&
				!portsPopoverRef.current.contains(e.target as Node) &&
				portsAnchorRef.current &&
				!portsAnchorRef.current.contains(e.target as Node)
			) {
				setPortsPopoverOpen(false);
			}
		}
		document.addEventListener("mousedown", handleClick);
		return () => document.removeEventListener("mousedown", handleClick);
	}, [portsPopoverOpen]);

	// Ports popover: viewport clamping (only reposition on open, not on port data updates)
	useLayoutEffect(() => {
		if (!portsPopoverOpen || !portsPopoverRef.current || !portsAnchorRef.current) return;
		const menu = portsPopoverRef.current.getBoundingClientRect();
		const trigger = portsAnchorRef.current.getBoundingClientRect();
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const pad = 8;
		let top = trigger.bottom + 6;
		let left = trigger.left;
		if (top + menu.height > vh - pad) top = trigger.top - menu.height - 6;
		if (left + menu.width > vw - pad) left = vw - menu.width - pad;
		if (left < pad) left = pad;
		if (top < pad) top = pad;
		setPortsPopoverPos({ top, left });
		setPortsPopoverVisible(true);
	}, [portsPopoverOpen]);

	// The ✓ acknowledges the click on the same tick — the dialog it opens still
	// has a git check streaming into it, so silence here reads as a dead button.
	async function handleQuickComplete(e: React.MouseEvent) {
		e.stopPropagation();
		setQuickCompleting(true);
		try {
			await handleMove("completed", { alwaysConfirm: true });
		} finally {
			setQuickCompleting(false);
		}
	}

	// Same contract as the ✓, for the one card whose Move-to menu is off.
	async function handleQuickCancel(e: React.MouseEvent) {
		e.stopPropagation();
		setQuickCancelling(true);
		try {
			await handleMove("cancelled", { alwaysConfirm: true });
		} finally {
			setQuickCancelling(false);
		}
	}

	async function handleMove(newStatus: TaskStatus, opts?: { alwaysConfirm?: boolean }) {
		// Intercept: todo → active status opens the LaunchVariantsModal
		if (task.status === "todo" && ACTIVE_STATUSES.includes(newStatus)) {
			setMenuOpen(false);
			// A draft would be refused by the lifecycle machine at the end of the
			// launch flow — say so now instead of walking the user through it.
			if (isDraft) {
				toast.error(t("kanban.draftNotDroppable"), { taskId: task.id });
				return;
			}
			onLaunchVariants(task, newStatus);
			return;
		}

		setMenuOpen(false);
		const isTerminal = newStatus === "completed" || newStatus === "cancelled";

		await moveTaskToStatus({
			task,
			project,
			newStatus,
			dispatch,
			t,
			onOpenTask: openTaskFromDialog,
			alwaysConfirm: opts?.alwaysConfirm,
			onMovingChange: (moving) =>
				isTerminal ? onSetMoving?.(task.id, moving) : setMoving(moving),
		});
	}

	async function handleMoveToCustomColumn(customColumnId: string) {
		setMenuOpen(false);
		setMoving(true);
		try {
			const updated = await api.request.moveTaskToCustomColumn({
				taskId: task.id,
				projectId: project.id,
				customColumnId,
				...(isTaskBlocked(task) ? { clearBlocked: true } : {}),
			});
			dispatch({ type: "updateTask", task: updated });
		} catch (err) {
			toast.error(t("task.failedMove", { error: String(err) }), { taskId: task.id });
		}
		setMoving(false);
	}

	async function handleDelete() {
		setMenuOpen(false);
		const confirmed = await confirm({
			title: t("task.delete"),
			message: t("task.confirmDelete", { title: displayTitle }),
			confirmLabel: t("task.deleteConfirmLabel"),
			danger: true,
		});
		if (!confirmed) return;
		try {
			await api.request.deleteTask({
				taskId: task.id,
				projectId: project.id,
			});
			dispatch({ type: "removeTask", taskId: task.id, projectId: project.id });
		} catch (err) {
			toast.error(t("task.failedDelete", { error: String(err) }), { taskId: task.id });
		}
	}

	async function handleCancelPreparation(e: React.MouseEvent) {
		e.stopPropagation();
		if (cancellingPreparation) return;
		setCancellingPreparation(true);
		try {
			const updated = await api.request.cancelTaskPreparation({
				taskId: task.id,
				projectId: project.id,
			});
			dispatch({ type: "updateTask", task: updated });
		} catch (err) {
			toast.error(t("task.failedMove", { error: String(err) }), { taskId: task.id });
			setCancellingPreparation(false);
			return;
		}
		setCancellingPreparation(false);
	}

	/** X button handler: cancel (from todo) or delete (from cancelled), with confirmation */
	async function handleDismiss(e: React.MouseEvent) {
		e.stopPropagation();
		if (isTodo) {
			const confirmed = await confirm({
				title: t("task.cancel"),
				message: t("task.confirmCancel", { title: displayTitle }),
				confirmLabel: t("task.confirmCancelLabel"),
				danger: true,
			});
			if (!confirmed) return;
			handleMove("cancelled");
		} else if (isCancelled) {
			handleDelete();
		}
	}

	const isCompleted = task.status === "completed";
	const preparingStage = task.preparingStage ?? "resolving-config";
	const preparingProgress = Math.max(
		4,
		Math.min(
			100,
			typeof task.preparingProgress === "number"
				? task.preparingProgress
				: getPreparingStageProgress(preparingStage),
		),
	);
	const preparingStageLabel = t(PREPARING_STAGE_LABELS[preparingStage]);

	function handleClick(e: React.MouseEvent) {
		if (contextMenu.swallowClick(e)) return;
		if (Date.now() < suppressOpenUntilRef.current) return;
		closeSummaryPreview();
		// A still-preparing task is `isDisabled` (no drag, dimmed) but must remain
		// openable so the main view can show its loading state instead of leaving
		// the previously-active task's terminal on screen.
		if (isDisabled && !isPreparing) return;
		if (cancellingPreparation) return;
		if (isDraft && onEditDraft && !menuOpen) {
			onEditDraft(task);
			return;
		}
		if (isActive && !menuOpen) {
			preview.close();
			if (onOpenWorkspaceTask) {
				onOpenWorkspaceTask(task, project, cardRef.current);
				return;
			}
			const openMode = getTaskOpenMode();
			if (openMode === "fullscreen") {
				navigate({ screen: "task", projectId: project.id, taskId: task.id });
			} else if (isActiveInSplit) {
				// Toggle: clicking the already-active card closes the split
				navigate({ screen: "project", projectId: project.id });
			} else {
				navigate({
					screen: "project",
					projectId: project.id,
					activeTaskId: task.id,
				});
			}
		} else if ((isCompleted || isCancelled || isTodo) && !menuOpen) {
			// Non-active cards (todo/completed/cancelled) have no terminal to open,
			// so a body click surfaces the task's detail. Todo previously only did
			// this from the title; matching it here keeps clicks consistent and lets
			// the keyboard hint ("jump to task") land somewhere for todo cards too.
			setDetailOpen(true);
		}
	}

	function openTaskFromDialog() {
		setDetailOpen(false);
		if (onOpenWorkspaceTask) {
			onOpenWorkspaceTask(task, project, cardRef.current);
			return;
		}
		const openMode = getTaskOpenMode();
		if (openMode === "fullscreen") {
			navigate({ screen: "task", projectId: project.id, taskId: task.id });
		} else {
			navigate({ screen: "project", projectId: project.id, activeTaskId: task.id });
		}
	}

	const taskLabelIds = task.labelIds ?? [];

	async function toggleLabel(labelId: string) {
		const newIds = taskLabelIds.includes(labelId)
			? taskLabelIds.filter((id) => id !== labelId)
			: [...taskLabelIds, labelId];
		try {
			const updated = await api.request.setTaskLabels({
				taskId: task.id,
				projectId: project.id,
				labelIds: newIds,
			});
			dispatch({ type: "updateTask", task: updated });
		} catch {
			// ignore
		}
	}

	function handleContextMenu(e: React.MouseEvent) {
		if (isShuttingDown) return;
		preview.close();
		closeSummaryPreview();
		contextMenu.handlers.onContextMenu(e);
	}

	function handleDragStart(e: React.DragEvent) {
		suppressOpenUntilRef.current = Date.now() + 1_000;
		preview.close();
		closeSummaryPreview();
		e.dataTransfer.setData("text/plain", task.id);
		e.dataTransfer.effectAllowed = "move";
		onDragStartProp(task.id);
	}

	function handleDragEnd() {
		suppressOpenUntilRef.current = Date.now() + 250;
	}

	function handleTitleClick(e: React.MouseEvent) {
		if (isDraft && onEditDraft) {
			e.stopPropagation();
			onEditDraft(task);
			return;
		}
		if (isTodo) {
			e.stopPropagation();
			setDetailOpen(true);
		}
	}

	const displayTitle = getTaskTitle(task);
	const hasLongDescription = task.description !== displayTitle;
	const launchFailedText = isTodo && task.preparationError
		? preparationBannerText(task.preparationError, t)
		: null;
	const openUnresolvedInDiff = onOpenUnresolvedComments
		? () => onOpenUnresolvedComments(task)
		: undefined;
	// PR signals — the same cluster the Active Tasks sidebar renders, extracted so
	// the two surfaces cannot drift.
	const prBadges = prInfo ? (
		<TaskPrBadges prInfo={prInfo} projectId={project.id} taskId={task.id} onShowUnresolved={openUnresolvedInDiff} earlierPullRequests={earlierPullRequests(task)} compact={threeRow} />
	) : null;

	function handleShowDescription(e: React.MouseEvent) {
		e.stopPropagation();
		setDetailOpen(true);
	}

	// Live three-row cards get the terminal preview; everything else compact keeps the text summary.
	const usesSummaryPreview = compact && !(threeRow && ACTIVE_STATUSES.includes(task.status));

	function handleCardMouseEnter(e: React.MouseEvent) {
		if (usesSummaryPreview) {
			if (menuOpen || isShuttingDown || !compactSummaryEnabled() || !cardRef.current) return;
			if (summaryPreviewTimerRef.current) clearTimeout(summaryPreviewTimerRef.current);
			summaryPreviewTimerRef.current = setTimeout(() => {
				if (!cardRef.current?.isConnected) return;
				setSummaryPreviewPos(compactSummaryPosition(cardRef.current.getBoundingClientRect()));
			}, SUMMARY_PREVIEW_DELAY);
			return;
		}
		if (!isActive || menuOpen || isShuttingDown) return;
		if (!cardRef.current) return;
		preview.handlers.onMouseEnter(task.id, cardRef.current, e.target);
	}

	function handleCardMouseLeave() {
		if (usesSummaryPreview) {
			closeSummaryPreview();
			return;
		}
		preview.handlers.onMouseLeave();
	}

	const showDismissButton = isTodo || isCancelled;

	// ---- LIFECYCLE zone inputs ----------------------------------------------
	const activeCol = task.customColumnId
		? (project.customColumns ?? []).find((c) => c.id === task.customColumnId)
		: null;
	// A parked task is one the user walked away from, so its rail offers ✕ in the
	// ✓'s place. Completing it is still one right-click away (Move to).
	const canQuickComplete = !isDisabled && !isHibernated && getAllowedTransitions(task.status).includes("completed");
	const canQuickCancel = !isDisabled && isHibernated && getAllowedTransitions(task.status).includes("cancelled");
	const railColor = isCompleting || isShuttingDown ? "#888" : blocked ? color : activeCol ? activeCol.color : color;

	// ---- IDENTITY zone inputs -----------------------------------------------
	const { agent, agentConfig, configLabel, hasLauncherIcon } = taskCardAgent(task, agents);
	// The preset is only what the agent was launched with; `/effort` and `/model`
	// move a live Claude session off it, and the statusLine dump is where that shows.
	const liveSession = useLiveSessionStats(task.id);
	const isClaudeAgent = agent ? agentKey(agent.baseCommand, agent.agentFamily) === "claude" : false;
	// A sleeping task runs nothing, and its resume relaunches with the preset again.
	const hasLiveSession = isActive && !isHibernated && !isAgentless;
	const drift = hasLiveSession && isClaudeAgent && agentConfig ? launchConfigDrift(agentConfig, liveSession) : null;
	const driftLabel = drift ? [drift.model, drift.effort].filter(Boolean).join(", ") : "";
	// A lone variant is not a variant — `1/1` says nothing, and the spelled-out
	// "Variant 1" ate the header room the config string exists for.
	const variantFraction = task.variantIndex !== null && groupMembers.length > 1
		? `${task.variantIndex}/${groupMembers.length}`
		: null;
	const [configRef, configTruncated] = useIsTruncated<HTMLSpanElement>(configLabel);
	// The header never wraps: on a crowded one the age stamps step aside, the
	// creation date first, before anything that names the task or its agent.
	const [locale] = useLocale();
	const identityRef = useRef<HTMLDivElement>(null);
	const identityKey = [configLabel, driftLabel, locale, isCoordinator, isDraft, isHibernated, isDisconnected, isAgentless, task.taskType, task.scratch, task.automationId, task.keepAlive?.enabled].join("|");
	const ageLevel = useShedOnOverflow(identityRef, 2, identityKey);
	const ageFit: AgeStampsFit = ageLevel === 2 ? "both" : ageLevel === 1 ? "activity" : "none";

	// ---- SIGNALS zone: read-only facts, grouped git / run / time -------------
	// Keyed here rather than on each badge: they are built as standalone nodes above
	// and only become a list at this point.
	const gitSignals = prBadges ? [<Fragment key="pr">{prBadges}</Fragment>] : [];
	const reviewedPr = reviewedPrLink(task, prInfo);
	if (reviewedPr) gitSignals.push(<ReviewedPrLink key="reviewed-pr" pr={reviewedPr} testId={`task-card-reviewed-pr-${task.id}`} />);
	const runSignals: React.ReactNode[] = [];
	if (isActive && ports && ports.length > 0) {
		runSignals.push(
			<Tooltip key="ports" content={t.plural("ports.count", ports.length)} detail={t("ttip.task.ports")}>
				<button
					ref={portsAnchorRef}
					onClick={(e) => {
						e.stopPropagation();
						if (!portsPopoverOpen && portsAnchorRef.current) {
							const rect = portsAnchorRef.current.getBoundingClientRect();
							setPortsPopoverPos({ top: rect.bottom + 6, left: rect.left });
							setPortsPopoverVisible(false);
						}
						setPortsPopoverOpen(!portsPopoverOpen);
					}}
					className="inline-flex h-5 flex-shrink-0 items-center gap-1 rounded bg-accent/10 px-1.5 font-mono text-dense text-accent transition-colors hover:bg-accent/20"
					aria-label={t.plural("ports.count", ports.length)}
				>
					<span className="text-micro leading-none" style={{ fontFamily: "'JetBrainsMono Nerd Font Mono'" }}>{""}</span>
					{ports.length}
				</button>
			</Tooltip>,
		);
	}
	if (isActive && resourceUsage) {
		runSignals.push(
			<span
				key="res"
				className={`inline-flex h-5 flex-shrink-0 items-center gap-1 rounded px-1.5 font-mono text-dense ${
					resourceUsage.rss > 4 * 1024 * 1024 * 1024
						? "text-red-400 bg-red-500/10"
						: resourceUsage.rss > 2 * 1024 * 1024 * 1024
							? "text-yellow-400 bg-yellow-500/10"
							: "text-fg-3 bg-fg/5"
				}`}
				title={t("resources.details", { cpu: resourceUsage.cpu.toFixed(1), memory: formatBytes(resourceUsage.rss) })}
			>
				<span className="text-micro leading-none" style={{ fontFamily: "'JetBrainsMono Nerd Font Mono'" }}>
					{"\u{F035B}"}
				</span>
				{formatBytes(resourceUsage.rss)}
				{resourceUsage.cpu >= 1 && (
					<>
						<span className="text-fg-muted">·</span>
						{resourceUsage.cpu.toFixed(0)}%
					</>
				)}
			</span>,
		);
	}
	const timeSignals: React.ReactNode[] = [];
	if (sched) {
		timeSignals.push(
			<div key="sched" className="relative flex-shrink-0">
				<Tooltip content={t("task.scheduledTooltip")}>
					<button
						data-testid="task-card-scheduled-badge"
						onClick={(e) => { e.stopPropagation(); setSchedPopoverOpen(!schedPopoverOpen); }}
						className="flex h-5 items-center gap-1 rounded px-1.5 text-micro text-accent transition-colors hover:bg-fg/5"
					>
						<ClockIcon className="w-3 h-3" />
						{formatCountdown(new Date(sched.at).getTime() - Date.now())}
					</button>
				</Tooltip>
				{schedPopoverOpen && (
					<div
						className="absolute bottom-full left-0 mb-1 z-30 min-w-[10rem] rounded-lg border border-edge bg-elevated shadow-lg py-1"
						onClick={(e) => e.stopPropagation()}
					>
						<button
							onClick={handleStartScheduledNow}
							className="w-full text-left px-3 py-1.5 text-xs text-fg hover:bg-fg/5 transition-colors"
						>
							{t("task.startNow")}
						</button>
						<button
							onClick={handleCancelSchedule}
							className="w-full text-left px-3 py-1.5 text-xs text-danger hover:bg-fg/5 transition-colors"
						>
							{t("task.cancelSchedule")}
						</button>
					</div>
				)}
			</div>,
		);
	}
	if (launchAfter) {
		const merged = launchAfter.until === "merged";
		const AfterIcon = merged ? StartAfterMergedIcon : StartAfterCompletedIcon;
		timeSignals.push(
			<div key="after" className="relative flex-shrink-0">
				<Tooltip content={t(merged ? "task.startsAfterMergedTooltip" : "task.startsAfterCompletedTooltip", { seq: String(launchAfter.seq) })}>
					<button
						type="button"
						data-testid="task-card-starts-after-chip"
						data-until={launchAfter.until}
						aria-haspopup="menu"
						aria-expanded={afterPopoverOpen}
						onClick={(e) => { e.stopPropagation(); setAfterPopoverOpen(!afterPopoverOpen); }}
						className="flex h-5 items-center gap-1 rounded px-1.5 text-micro text-accent transition-colors hover:bg-fg/5"
					>
						<AfterIcon className="w-3 h-3" />
						{t(merged ? "task.startsAfterMerge" : "task.startsAfter", { seq: String(launchAfter.seq) })}
					</button>
				</Tooltip>
				{afterPopoverOpen && (
					<div
						role="menu"
						className="absolute bottom-full left-0 mb-1 z-30 min-w-[10rem] rounded-lg border border-edge bg-elevated shadow-lg py-1"
						onClick={(e) => e.stopPropagation()}
					>
						<button
							role="menuitem"
							onClick={handleStartAfterNow}
							className="w-full text-left px-3 py-1.5 text-xs text-fg hover:bg-fg/5 transition-colors"
						>
							{t("task.startNow")}
						</button>
						<button
							role="menuitem"
							onClick={handleRemoveStartAfter}
							className="w-full text-left px-3 py-1.5 text-xs text-danger hover:bg-fg/5 transition-colors"
						>
							{t("task.removeStartAfter")}
						</button>
					</div>
				)}
			</div>,
		);
	}
	// Read-only: only open dependencies show. A card with none, or with all done, shows nothing.
	// The start-after prerequisite already has its own chip above.
	const openDeps = task.status === "completed" || task.status === "cancelled" ? [] : (dependency?.open ?? []).filter((d) => d.taskId !== launchAfter?.taskId);
	if (openDeps.length > 0) {
		const shown = formatDependencyRefs(openDeps.slice(0, 3)) + (openDeps.length > 3 ? ", …" : "");
		timeSignals.push(
			<Tooltip key="blocked" content={t(isTodo ? "task.blockedByTooltip" : "task.blockedByTooltipStarted", { refs: formatDependencyRefs(openDeps) })}>
				<span data-testid="task-card-blocked-chip" className="flex h-5 flex-shrink-0 items-center gap-1 rounded px-1.5 text-micro text-fg-3">
					<DependencyBlockedIcon className="w-3 h-3" />
					{t("task.blockedBy", { refs: shown })}
				</span>
			</Tooltip>,
		);
	}
	if (!isTodo) {
		timeSignals.push(
			<ScheduledMessagesChip key="msgs" task={task} project={project} dispatch={dispatch} placement="up" />,
		);
	}
	const variantDots = (
		<VariantDots
			groupMembers={groupMembers}
			currentTaskId={task.id}
			statusColors={statusColors}
			agents={agents}
			navigate={navigate}
			projectId={project.id}
			onOpen={preview.close}
			testId={`variant-indicator-${task.id}`}
		/>
	);

	// A group separator, so compartments read apart without extra colour.
	const groupDivider = <span aria-hidden="true" className="h-4 w-px flex-shrink-0 bg-edge" />;
	const signalGroups: React.ReactNode[] = [];
	if (gitSignals.length) {
		signalGroups.push(
			<div key="git" data-testid="task-card-status-badges" className="flex min-w-0 flex-wrap items-center gap-1">
				{Children.toArray(gitSignals)}
			</div>,
		);
	}
	if (runSignals.length) {
		signalGroups.push(
			<div key="run" data-testid="task-card-run-signals" className="flex min-w-0 flex-wrap items-center gap-1">
				{Children.toArray(runSignals)}
			</div>,
		);
	}
	if (timeSignals.length) {
		signalGroups.push(
			<div key="time" data-testid="task-card-time-signals" className="flex min-w-0 flex-wrap items-center gap-1">
				{Children.toArray(timeSignals)}
			</div>,
		);
	}

	// ---- The dev-server split control ---------------------------------------
	// Left half opens the lowest port, right half stops. A stopped server has
	// nothing to open and nothing to stop, so the control disappears instead of
	// sitting there inert and pulling the eye across the whole board.
	// Which port the pill opens: the default server's, else the first running
	// one's. A task can run several servers, and the card stays one control.
	const devServers = devServer?.servers ?? [];
	const devPrimary = devServers.find((entry) => entry.isDefault && entry.running)
		?? devServers.find((entry) => entry.running);
	const devPort = devPrimary?.ports[0] ?? devServer?.ports[0] ?? null;
	const devDeclared = devServer?.declaredCount ?? 0;
	const devRunningCount = devServer?.runningCount ?? 0;
	const devConflict = (devServer?.conflictPorts.length ?? 0) > 0;
	// Running with nothing listening yet is a server still booting — the only
	// honest reading, and it needs no extra state from the backend.
	const devStarting = devServer?.running === true && devPort === null;
	const devTone = devServer?.running
		? devStarting
			? "border-warning/40 bg-warning/10 text-warning"
			: "border-success/30 bg-success/10 text-success"
		: "border-danger/40 bg-danger/10 text-danger";
	const devLabel = devServer?.running
		? devStarting ? t("task.devStarting") : `:${devPort}`
		: t("task.devPortBusy");
	const devDetail = devServer?.running
		? devStarting
			? t("ttip.task.devStarting")
			: t("ttip.task.devOpen", { ports: devServer.ports.map((p) => `:${p}`).join(" ") })
		: t("ttip.task.devConflict", { ports: devServer?.conflictPorts.map((p) => `:${p}`).join(" ") ?? "" });

	const devServerControl = isActive && devServer && (devServer.running || devConflict) ? (
		<span
			data-testid="task-card-dev-control"
			data-dev-state={devServer.running ? (devStarting ? "starting" : "running") : "conflict"}
			className={`flex ${threeRow ? "h-[18px] rounded" : "h-6 rounded-lg"} flex-shrink-0 items-center overflow-hidden border ${devTone}`}
		>
			<Tooltip content={devLabel} detail={devDetail}>
				<button
					onClick={(e) => {
						e.stopPropagation();
						if (devPort !== null) window.open(`http://localhost:${devPort}`, "_blank");
					}}
					className="flex h-full items-center gap-1 px-1 font-mono text-dense transition-colors hover:bg-fg/5 disabled:cursor-default"
					aria-label={devPort !== null ? t("task.devOpenAria", { port: String(devPort) }) : devLabel}
					disabled={devPort === null}
				>
					{devStarting
						? <span className="h-1.5 w-1.5 flex-shrink-0 animate-spin rounded-[1px] border border-current border-t-transparent" />
						: <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full bg-current ${devServer.running ? "motion-safe:animate-pulse" : ""}`} />}
					{devLabel}
					{/* Several declared servers: how many of them are up, so the board
					    stays scannable without a control per server. */}
					{devDeclared > 1 && (
						<span className="text-dense opacity-70" data-testid="task-card-dev-count">
							{devRunningCount}/{devDeclared}
						</span>
					)}
				</button>
			</Tooltip>
			{/* Danger INK on a hover tint, never a fill: stopping a dev server loses
			    nothing, so it must not read as an error from across the room. */}
			<Tooltip content={devDeclared > 1 ? t("task.devStopAll") : t("task.devStop")} detail={t("ttip.task.devStop")}>
				<button
					onClick={async (e) => {
						e.stopPropagation();
						try {
							// A card-level action is coarse on purpose: it stops every
							// server of the task, never one of several.
							await api.request.stopDevServer({ taskId: task.id, projectId: project.id, all: true });
						} catch (err) {
							toast.error(t("task.devStopFailed", { error: String(err) }));
						}
					}}
					className="flex h-full items-center border-l border-danger/20 px-1 text-danger transition-colors hover:bg-danger/15 disabled:opacity-40"
					aria-label={devDeclared > 1 ? t("task.devStopAll") : t("task.devStop")}
					disabled={isDisabled || !devServer.running}
				>
					<span className="h-1.5 w-1.5 bg-current" />
				</button>
			</Tooltip>
		</span>
	) : null;

	const watchButton = (
		<Tooltip content={task.watched ? t("task.unwatchTooltip") : t("task.watchTooltip")} detail={t("ttip.task.watch")}>
			<button
				onClick={async (e) => {
					e.stopPropagation();
					try {
						const updated = await api.request.toggleTaskWatch({
							taskId: task.id,
							projectId: project.id,
							watched: !task.watched,
						});
						dispatch({ type: "updateTask", task: updated });
					} catch {
						// Toggle failed silently — secondary action
					}
				}}
				className={`task-anim flex flex-shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-xs transition-[opacity,color,background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.96] hover:bg-fg/5 ${
					task.watched ? "text-accent font-medium" : "text-fg-3 hover:text-fg"
				}`}
				aria-label={task.watched ? t("task.unwatchTooltip") : t("task.watchTooltip")}
				disabled={isDisabled}
			>
				{task.watched ? <WatchingIcon className="h-3.5 w-3.5 flex-shrink-0" /> : <WatchIcon className="h-3.5 w-3.5 flex-shrink-0" />}
				{!devServerControl && <span className="text-micro">{task.watched ? t("task.watching") : t("task.watch")}</span>}
			</button>
		</Tooltip>
	);

	const compactStateBadge = blocked ? { label: t("task.blocked"), className: "border-edge-active text-fg-2" } : isCoordinator
		? { label: t("task.coordinatorBadge"), className: "border-success/60 text-success-strong" }
		: task.taskType === "board-cleanup"
			? { label: t("task.boardCleanupBadge"), className: "border-danger/60 text-danger-strong" }
		: task.taskType === "pr-review"
			? { label: t("task.prReviewBadge"), className: "border-transparent text-fg-3" }
			: isDraft
				? { label: t("task.draftBadge"), className: "border-edge-active text-fg-3" }
				: isHibernated
					? { label: t("task.hibernatedBadge"), className: "border-edge-active text-fg-muted" }
					: isAgentless
						? { label: t("task.noAgentBadge"), className: "task-badge-offline border-edge-active text-fg-muted" }
						: null;

	if (compact && threeRow && !narrow) {
		const assignedLabels = taskLabelIds
			.map((id) => (project.labels ?? []).find((label) => label.id === id))
			.filter((label) => label !== undefined);
		const trayButton = "flex h-[18px] w-5 flex-shrink-0 items-center justify-center rounded transition-[color,background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.96]";
		const neutralTrayButton = `${trayButton} text-fg-2 hover:bg-fg/10 hover:text-fg`;
		const traySurface = cardStyle === "title-bar" ? "ring-1 ring-inset ring-edge/60" : "shadow-popover";
		const trayReveal = `pointer-events-none absolute right-[5px] z-10 flex items-center gap-px rounded bg-elevated opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 ${traySurface}`;
		const showRun = isTodo && !isDraft && !isPreparing;
		const showComplete = canQuickComplete && !isTodo && !isCancelled;
		const showOpenIn = isActive && !!task.worktreePath && !isDisabled;
		const showWatch = isActive && !isDisabled;
		const showAddVariant = isActive && !spawnVariantHidden && !isDisabled;
		const hasLifecycleActions = showRun || showComplete || canQuickCancel || showDismissButton || isPreparing;
		const statusTriggerLabel = `${blocked ? t("task.blocked") : activeCol?.name ?? task.status}. ${t("task.moveTo")}`;
		const priorityIsQuiet = (task.priority ?? DEFAULT_PRIORITY) === "P3" || (task.priority ?? DEFAULT_PRIORITY) === "P4";
		const accentColor = needsInput ? statusColors["user-questions"] : railColor;

		const bellBadge = (position: string) => bellCount > 0 && (
			<span data-testid="task-card-bell" className={`z-10 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red-500 px-0.5 text-nano font-bold leading-none text-white shadow-[0_2px_6px_rgb(239_68_68_/_0.45)] ${position}`}>
				{bellCount > 9 ? "9+" : bellCount}
			</span>
		);
		const agentGlyph = agent && (hasLauncherIcon ? <AgentLauncherBadge agent={agent} size={14} /> : (
			<span role="img" aria-label={agent.name} title={agent.name} className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] bg-fg/10 text-nano font-bold leading-none text-fg-2">
				{agent.name.slice(0, 1).toUpperCase()}
			</span>
		));
		const seqMark = (className: string) => (
			<span className={`flex-shrink-0 ${className}`}>
				#{task.seq}
				{variantFraction && <span className="ml-0.5 text-accent/60">{variantFraction}</span>}
			</span>
		);
		const projectMark = showProjectMark && (
			<span data-testid="task-card-project-mark" className="max-w-[35%] shrink-0 truncate font-sans font-semibold text-fg-3" title={projectDisplayName(project, t("ops.boardName"))}>
				{projectDisplayName(project, t("ops.boardName"))}
			</span>
		);
		const stateBadge = needsInput ? (
			<span
				data-testid="task-card-needs-input"
				className="flex-shrink-0 rounded border px-1 font-sans font-semibold leading-3"
				style={{ color: statusColors["user-questions"], borderColor: `${statusColors["user-questions"]}80`, background: `${statusColors["user-questions"]}18` }}
			>
				{t("task.needsInput")}
			</span>
		) : compactStateBadge && (
			<span data-testid="task-card-state-badge" className={`max-w-24 flex-shrink-0 truncate rounded border border-dashed px-1 font-sans font-semibold leading-3 ${compactStateBadge.className}`}>
				{compactStateBadge.label}
			</span>
		);
		const metaMarks = (
			<>
				{epic && (
					<span className="min-w-0 flex-shrink">
						<EpicChip epic={epic} testId="task-card-epic" onClick={onFilterByEpic ? (e) => { e.stopPropagation(); onFilterByEpic(epic); } : undefined} />
					</span>
				)}
				{lineage && <span className="flex-shrink-0 [&>div]:mt-0"><LineageCluster lineage={lineage} /></span>}
				{task.watched && <WatchingIcon className="h-2.5 w-2.5 flex-shrink-0 text-accent" />}
				{task.scratch && <span className="flex-shrink-0 text-fg-3" title={t("task.scratchSession")}>&gt;_</span>}
				<NativeBackendMark task={task} className="h-3 w-3 flex-shrink-0" testId="task-card-native-backend" />
				<ForeignCodeMark task={task} className="h-3 w-3 flex-shrink-0" testId="task-card-foreign-code" />
			</>
		);
		const configText = isTodo && task.preparationError ? (
			<span role="alert" title={t("task.launchFailed", { error: task.preparationError })} className="min-w-0 flex-1 truncate text-danger">
				{t("task.launchFailed", { error: task.preparationError })}
			</span>
		) : (
			<span data-testid="task-card-config" className="min-w-12 flex-1 truncate" title={configLabel || undefined}>
				{isPreparing ? preparingStageLabel : agentConfig?.name ?? agent?.name ?? ""}
			</span>
		);
		const showLabelNames = cardStyle === "title-bar";
		const labelPickerTrigger = (
			<>
				{assignedLabels.length > 0 && (
					<button
						ref={pickerAnchorRef}
						type="button"
						data-testid="task-card-labels"
						aria-label={assignedLabels.map((label) => label.name).join(", ")}
						title={assignedLabels.map((label) => label.name).join(", ")}
						onClick={(e) => { e.stopPropagation(); setPickerOpen(true); }}
						className={showLabelNames
							? "mx-2 mb-1 mt-0.5 flex min-w-0 items-center gap-1 self-start max-w-[calc(100%-1rem)] rounded hover:bg-fg/10"
							: "flex h-3.5 flex-shrink-0 items-center gap-0.5 rounded px-0.5 hover:bg-fg/10"}
					>
						{assignedLabels.map((label) => showLabelNames ? (
							<span key={label.id} className="inline-flex min-w-0 items-center gap-1 rounded px-1 py-px text-dense font-medium leading-tight text-fg-2" style={{ background: `color-mix(in srgb, ${label.color} 16%, transparent)` }}>
								<span aria-hidden="true" className="h-1 w-1 shrink-0 rounded-full" style={{ background: label.color }} />
								<span className="truncate">{label.name}</span>
							</span>
						) : (
							<span key={label.id} aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: label.color }} />
						))}
					</button>
				)}
				{pickerOpen && pickerAnchorRef.current && (
					<LabelPicker project={project} onCreateLabel={(name) => createProjectLabel({ project, name, dispatch, t, taskId: task.id })} onClose={() => setPickerOpen(false)} anchorEl={pickerAnchorRef.current} selectedIds={taskLabelIds} onToggle={toggleLabel} />
				)}
			</>
		);
		const signals = (gitSignals.length > 0 || runSignals.length > 0 || timeSignals.length > 0 || (isActive && devPort !== null)) && (
			<div data-testid="task-card-signals" className="flex h-3.5 min-w-0 flex-nowrap items-center gap-1 overflow-hidden [&>*]:!h-3.5">
				{isActive && devServer?.running && devPort !== null && <span data-testid="task-card-dev-port" className="flex-shrink-0 text-success">:{devPort}</span>}
				{prBadges}
				{reviewedPr && <ReviewedPrLink pr={reviewedPr} testId={`task-card-reviewed-pr-${task.id}`} />}
				{Children.toArray(runSignals)}
				{Children.toArray(timeSignals)}
			</div>
		);

		const lifecycleButtons = (
			<>
				{showRun && (
					<Tooltip content={t("task.run")} detail={t("ttip.task.run")}>
						<button type="button" onClick={(e) => { e.stopPropagation(); onLaunchVariants(task, "in-progress"); }} aria-label={t("task.run")} disabled={isDisabled} className={`${trayButton} text-success hover:bg-success/15`}>
							<PlayIcon className="h-3 w-3" />
						</button>
					</Tooltip>
				)}
				{showComplete && (
					<Tooltip content={t("pipeline.completeTooltip")}>
						<button type="button" onClick={handleQuickComplete} disabled={quickCompleting} aria-label={t("pipeline.completeTooltip")} className={`${trayButton} text-success hover:bg-success/15`}>
							{quickCompleting ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-success/30 border-t-success" /> : <CompleteCheckIcon className="h-3 w-3" />}
						</button>
					</Tooltip>
				)}
				{(canQuickCancel || showDismissButton || isPreparing) && (
					<Tooltip content={isCancelled ? t("task.delete") : t("task.cancel")}>
						<button
							type="button"
							onClick={isPreparing ? handleCancelPreparation : canQuickCancel ? handleQuickCancel : handleDismiss}
							disabled={quickCancelling || cancellingPreparation}
							aria-label={isCancelled ? t("task.delete") : t("task.cancel")}
							className={`${trayButton} text-fg-2 hover:bg-danger/15 hover:text-danger`}
						>
							<svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6l12 12" /></svg>
						</button>
					</Tooltip>
				)}
			</>
		);
		const secondaryButtons = (
			<>
				{devServerControl}
				{showOpenIn && (
					<Tooltip content={t("openIn.menuTitle")} detail={t("ttip.openIn.menu")}>
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								const rect = e.currentTarget.getBoundingClientRect();
								setCtxMenuPos({ top: rect.bottom + 4, left: rect.left });
								setCtxMenuOpen(true);
							}}
							aria-label={t("openIn.menuTitle")}
							className={`${trayButton} text-accent hover:bg-accent/15`}
						>
							<OpenInIcon className="h-3 w-3" />
						</button>
					</Tooltip>
				)}
				{showWatch && (
					<Tooltip content={task.watched ? t("task.unwatchTooltip") : t("task.watchTooltip")} detail={t("ttip.task.watch")}>
						<button
							type="button"
							onClick={async (e) => {
								e.stopPropagation();
								try {
									const updated = await api.request.toggleTaskWatch({ taskId: task.id, projectId: project.id, watched: !task.watched });
									dispatch({ type: "updateTask", task: updated });
								} catch {
									// Toggle failed silently — secondary action
								}
							}}
							aria-label={task.watched ? t("task.unwatchTooltip") : t("task.watchTooltip")}
							className={task.watched ? `${trayButton} text-accent hover:bg-accent/15` : neutralTrayButton}
						>
							{task.watched ? <WatchingIcon className="h-3 w-3" /> : <WatchIcon className="h-3 w-3" />}
						</button>
					</Tooltip>
				)}
				{showAddVariant && (
					<Tooltip content={t("task.addVariant")} detail={t("ttip.task.addVariant")}>
						<button type="button" onClick={(e) => { e.stopPropagation(); preview.close(); onAddAttempts(task); }} aria-label={t("task.addVariant")} className={neutralTrayButton}>
							<svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
						</button>
					</Tooltip>
				)}
				<Tooltip content={t("task.moreActions")}>
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation();
							preview.close();
							closeSummaryPreview();
							const rect = e.currentTarget.getBoundingClientRect();
							contextMenu.open({ x: rect.left, y: rect.bottom + 4 });
						}}
						aria-label={t("task.moreActions")}
						className={neutralTrayButton}
					>
						<svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
					</button>
				</Tooltip>
			</>
		);
		const combinedTray = (position: string) => (
			<div data-testid="task-card-tray" className={`${trayReveal} ${position}`}>
				{cardStyle === "avatar-ring" && priorityIsQuiet && <PriorityBadge priority={task.priority} onChange={handleSetPriority} className="mx-0.5" quietLowLevels />}
				{hasLifecycleActions && <div data-testid="task-card-hover-actions" className="flex items-center gap-px">{lifecycleButtons}</div>}
				{!isShuttingDown && <div data-testid="task-card-secondary-actions" className="flex items-center gap-px">{secondaryButtons}</div>}
			</div>
		);

		const cardOverlays = (
			<>
				{isPreparing && (
					<div
						role="progressbar"
						aria-label={t("task.preparing")}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={preparingProgress}
						aria-valuetext={preparingStageLabel}
						className="absolute inset-x-0.5 bottom-0 h-0.5 bg-fg/10"
					>
						<div className="h-full bg-accent transition-[width] duration-300 ease-out" style={{ width: `${preparingProgress}%` }} />
					</div>
				)}
				{isMovingProp && <div className="absolute inset-0 z-20 grid place-items-center bg-base/50"><span className="h-4 w-4 animate-spin rounded-full border-2 border-fg-muted/30 border-t-accent" /></div>}
				{isShuttingDown && <TaskShutdownOverlay />}

				{detailOpen && createPortal(
					<TaskDetailModal task={task} project={project} dispatch={dispatch} onClose={() => setDetailOpen(false)} onOpenTask={openTaskFromDialog} onLaunchVariants={onLaunchVariants} navigate={navigate} />,
					document.body,
				)}
				<StatusMenuPortal menu={statusMenu} narrow={narrow} title={t("task.moveTo")} sheetTestId="task-status-sheet">
					<TaskBlockAction task={task} dispatch={dispatch} onClose={() => setMenuOpen(false)} />
					<PipelineDropdown currentStatus={task.status} onMove={handleMove} onMoveToCustomColumn={handleMoveToCustomColumn} onDelete={isCancelled ? handleDelete : undefined} customColumns={project.customColumns} currentCustomColumnId={task.customColumnId} project={project} hideHeader />
					{hasLiveAgent && (
						<>
							<div className="mx-3 my-1 border-t border-edge-active" />
							<PipelineMenuAction icon={<SendLaterIcon className="h-4 w-4" />} label={t("task.sendMessageLater")} onClick={(event) => { event.stopPropagation(); setMenuOpen(false); setScheduleMsgOpen(true); }} />
						</>
					)}
				</StatusMenuPortal>
				<TaskContextMenu
					task={task}
					project={project}
					dispatch={dispatch}
					pos={contextMenu.pos}
					onClose={contextMenu.close}
					onOpenTask={openTaskFromDialog}
					onOpenDetails={() => setDetailOpen(true)}
					onShowFamily={lineage ? (lineage.onFilterByParent ?? lineage.onFilterByChildren ?? undefined) : undefined}
					testId={`card-task-menu-${task.id}`}
				/>
				{ctxMenuOpen && task.worktreePath && <OpenInMenu position={ctxMenuPos} path={task.worktreePath} taskId={task.id} onClose={() => setCtxMenuOpen(false)} />}
				{scheduleMsgOpen && createPortal(<ScheduleMessageModal task={task} project={project} dispatch={dispatch} onClose={() => setScheduleMsgOpen(false)} />, document.body)}
				{summaryPreviewPos && createPortal(
					<div data-testid="workspace-task-summary-preview" className="pointer-events-none fixed z-50 w-[22.5rem] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-edge-active bg-overlay shadow-2xl shadow-black/50" style={{ left: summaryPreviewPos.left, top: summaryPreviewPos.top }}>
						<div className="border-b border-edge px-3 py-2.5">
							<div className="text-nano font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("workspaceCard.fullTitle")}</div>
							<div className="mt-1 line-clamp-3 break-words text-sm font-semibold leading-snug text-fg streamer-private">{displayTitle}</div>
						</div>
						<div className="px-3 py-2.5">
							<div className="text-nano font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("workspaceCard.latestUpdate")}</div>
							<p className={`mt-1 line-clamp-5 whitespace-pre-wrap break-words text-xs leading-relaxed ${latestUpdate ? "text-fg-2" : "italic text-fg-muted"}`}>{latestUpdate ?? t("workspaceCard.noLatestUpdate")}</p>
						</div>
					</div>,
					document.body,
				)}
				{isActive && (
					<TerminalPreviewPopover
						{...preview.state}
						taskId={task.id}
						projectId={project.id}
						overview={task.overview ?? null}
						userOverview={task.userOverview ?? null}
						description={task.description}
						attentionReasons={bellReasons}
						task={task}
						agents={agents}
					/>
				)}
			</>
		);

		const cardRootProps = {
			ref: cardRef,
			"data-task-id": task.id,
			"data-hint-id": task.id,
			"data-help-id": "board.task-card",
			"data-testid": "workspace-three-row-task-card",
			"data-card-style": cardStyle,
			"data-needs-input": needsInput || undefined,
			draggable: !isDisabled && !detailOpen && !isHibernated,
			onDragStart: handleDragStart,
			onDragEnd: handleDragEnd,
			...contextMenu.handlers,
			onContextMenu: handleContextMenu,
			onMouseEnter: handleCardMouseEnter,
			onMouseLeave: handleCardMouseLeave,
			onClick: handleClick,
		};
		const cardFrame = `${
			isDraft ? "border-dashed border-edge-active" : isCoordinator ? "border-dashed border-success/60" : task.taskType === "board-cleanup" ? "border-dashed task-card-board-cleanup" : isActiveInSplit ? "border-accent ring-1 ring-accent/70" : "border-transparent ring-1 ring-edge/70"
		} ${isActive || isCompleted || isCancelled ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"} ${
			isCompleting || isShuttingDown ? "pointer-events-none grayscale opacity-40" : isPreparing ? "opacity-70" : isDisabled ? "pointer-events-none opacity-50" : isHibernated || isAgentless ? "task-card-idle grayscale opacity-60" : ""
		}`;
		const needsInputTint = needsInput ? {
			background: `${statusColors["user-questions"]}1f`,
			borderColor: `${statusColors["user-questions"]}80`,
		} : undefined;
		const title = (
			<span
				data-testid="task-card-title"
				onClick={handleTitleClick}
				className={`line-clamp-2 min-w-0 flex-1 break-words text-fg streamer-private ${cardStyle === "title-bar" ? "text-sm-plus leading-[18px]" : "text-xs leading-4"} ${cardStyle === "classic" ? "font-semibold" : "font-medium"}`}
			>
				{displayTitle}
			</span>
		);

		if (cardStyle === "avatar-ring") {
			const stage = getPipelineIndex(task.status) + 1;
			const ringShare = blocked || activeCol ? 1 : stage / PIPELINE_STAGES.length;
			const ringIdle = isHibernated || isAgentless;
			return (
				<div
					{...cardRootProps}
					className={`group relative flex h-[58px] min-w-0 items-stretch gap-2 overflow-hidden rounded-lg border bg-raised/70 py-1.5 pl-2 pr-[7px] text-left transition-[transform,box-shadow,background-color,border-color,opacity,filter] duration-150 ease-out hover:-translate-y-px hover:bg-raised-hover hover:shadow-card-hover ${cardFrame}`}
					style={needsInputTint}
				>
					<div className="relative mt-0.5 h-7 w-7 flex-shrink-0">
						<button
							ref={statusMenu.triggerRef}
							type="button"
							onClick={statusMenu.toggle}
							disabled={isDisabled || isHibernated}
							aria-label={statusTriggerLabel}
							data-testid="task-card-rail"
							className="relative grid h-7 w-7 place-items-center rounded-full transition-[filter,transform] hover:brightness-125 motion-safe:active:scale-[0.96] disabled:opacity-50"
						>
							{ringIdle ? (
								<span aria-hidden="true" className="absolute inset-0 rounded-full border-2 border-dashed border-fg-muted/60" />
							) : (
								<span
									aria-hidden="true"
									data-testid="task-card-status-ring"
									className="absolute inset-0 rounded-full"
									style={{
										background: `conic-gradient(${accentColor} ${ringShare * 100}%, rgb(var(--text-muted) / 0.3) 0)`,
										WebkitMaskImage: "radial-gradient(circle, transparent 11.5px, #000 12px)",
										maskImage: "radial-gradient(circle, transparent 11.5px, #000 12px)",
										opacity: isSideBranch(task.status) ? 0.55 : 1,
									}}
								/>
							)}
							<span data-testid="task-card-agent" className="relative grid h-5 w-5 place-items-center rounded-full bg-fg/10">
								{blocked ? <span aria-hidden="true" className="text-dense font-bold leading-none" style={{ color: railColor }}>Ⅱ</span>
									: agentGlyph || <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: railColor }} />}
							</span>
						</button>
						{bellBadge("absolute -right-1.5 -top-1")}
					</div>

					<div className="flex min-w-0 flex-1 flex-col justify-between">
						<div className="flex min-w-0 items-start gap-1.5">
							{title}
							{!priorityIsQuiet && <PriorityBadge priority={task.priority} onChange={handleSetPriority} className="flex-shrink-0" />}
						</div>
						<div data-testid="task-card-identity" className="flex h-3.5 min-w-0 items-center gap-[5px] overflow-hidden text-dense text-fg-muted">
							{seqMark("font-mono text-fg-3")}
							{projectMark}
							{stateBadge}
							{metaMarks}
							{configText}
							{variantDots}
							{labelPickerTrigger}
							{signals}
						</div>
					</div>

					{combinedTray("bottom-1")}
					{cardOverlays}
				</div>
			);
		}

		if (cardStyle === "title-bar") {
			return (
				<div
					{...cardRootProps}
					className={`group relative flex h-fit min-w-0 flex-col overflow-hidden rounded-lg border bg-raised/70 text-left transition-[transform,box-shadow,background-color,border-color,opacity,filter] duration-150 ease-out hover:-translate-y-px hover:bg-raised-hover hover:shadow-card-hover ${cardFrame}`}
					style={needsInput ? { borderColor: `${statusColors["user-questions"]}80` } : undefined}
				>
					<div
						data-testid="task-card-identity"
						className="flex h-5 min-w-0 flex-shrink-0 items-center gap-[5px] overflow-hidden border-b border-edge/40 pl-1 pr-1.5 text-dense text-fg-muted"
						style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${accentColor} ${needsInput ? 30 : 16}%, transparent), transparent 80%)` }}
					>
						<button
							ref={statusMenu.triggerRef}
							type="button"
							onClick={statusMenu.toggle}
							disabled={isDisabled || isHibernated}
							aria-label={statusTriggerLabel}
							data-testid="task-card-rail"
							className="relative flex h-4 w-4 flex-shrink-0 items-center justify-center rounded transition-[filter,transform] hover:bg-fg/10 hover:brightness-125 motion-safe:active:scale-[0.96] disabled:opacity-50"
						>
							{blocked
								? <span aria-hidden="true" className="font-bold leading-none" style={{ color: railColor }}>Ⅱ</span>
								: <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: accentColor, boxShadow: `0 0 5px ${accentColor}` }} />}
						</button>
						{seqMark("font-mono text-fg-2")}
						<PriorityBadge priority={task.priority} onChange={handleSetPriority} quietLowLevels className={priorityIsQuiet ? "bg-fg/10" : ""} />
						{agentGlyph && <span data-testid="task-card-agent" className="flex flex-shrink-0 items-center">{agentGlyph}</span>}
						{projectMark}
						{stateBadge}
						{metaMarks}
						{configText}
						{variantDots}
						{bellBadge("flex-shrink-0")}
						{signals}
					</div>
					<div className="relative px-2 py-0.5">
						{title}
						{combinedTray("top-0.5")}
					</div>
					{labelPickerTrigger}
					{cardOverlays}
				</div>
			);
		}

		return (
			<div
				{...cardRootProps}
				className={`group relative flex h-[58px] min-w-0 items-stretch overflow-hidden rounded-lg border bg-raised/70 text-left transition-[transform,box-shadow,background-color,border-color,opacity,filter] duration-150 ease-out hover:-translate-y-px hover:bg-raised-hover hover:shadow-card-hover ${cardFrame}`}
				style={needsInputTint}
			>
				<div aria-hidden="true" className="w-0.5 flex-shrink-0" style={{ background: railColor }} />
				<div className="flex w-6 flex-shrink-0 flex-col items-center pt-1">
					<button
						ref={statusMenu.triggerRef}
						type="button"
						onClick={statusMenu.toggle}
						disabled={isDisabled || isHibernated}
						aria-label={statusTriggerLabel}
						data-testid="task-card-rail"
						className="relative flex h-4 w-6 flex-shrink-0 items-center justify-center text-fg-3 transition-[filter,transform] hover:brightness-125 motion-safe:active:scale-[0.96] disabled:opacity-50"
					>
						{bellBadge("absolute -top-1 left-0")}
						{blocked ? <span aria-hidden="true" style={{ color: railColor }}>Ⅱ</span> : activeCol ? (
							<span className="h-3 w-3 rounded-full" style={{ background: railColor, boxShadow: `0 0 6px ${railColor}60` }} />
						) : (
							<PipelineRing status={task.status} size="compact" tooltip={false} />
						)}
					</button>
					{agent && (
						<span data-testid="task-card-agent" className="flex h-4 flex-shrink-0 items-center justify-center">
							{agentGlyph}
						</span>
					)}
				</div>

				<div className="flex min-w-0 flex-1 flex-col gap-px pb-1 pr-[7px] pt-1">
					<div className="flex h-8 min-w-0 items-start gap-1.5">
						{title}
						<PriorityBadge priority={task.priority} onChange={handleSetPriority} className="flex-shrink-0" quietLowLevels />
					</div>
					<div data-testid="task-card-identity" className="flex h-3.5 min-w-0 items-center gap-[5px] overflow-hidden font-mono text-dense text-fg-muted">
						{seqMark("text-accent/70")}
						{projectMark}
						{stateBadge}
						{metaMarks}
						{configText}
						{variantDots}
						{labelPickerTrigger}
						{signals}
					</div>
				</div>

				{hasLifecycleActions && (
					<div data-testid="task-card-hover-actions" className={`${trayReveal} top-[18px]`}>
						{lifecycleButtons}
					</div>
				)}
				{!isShuttingDown && (
					<div data-testid="task-card-secondary-actions" className={`${trayReveal} bottom-0.5`}>
						{secondaryButtons}
					</div>
				)}
				{cardOverlays}
			</div>
		);
	}

	if (compact && !narrow) {
		const hasLineage = lineage && (lineage.parentLabel !== null || lineage.childCount > 0);

		return (
			<div
				ref={cardRef}
				data-task-id={task.id}
				data-hint-id={task.id}
				data-help-id="board.task-card"
				data-testid="workspace-compact-task-card"
				data-needs-input={needsInput || undefined}
				draggable={!isDisabled && !detailOpen && !isHibernated}
				onDragStart={handleDragStart}
				onDragEnd={handleDragEnd}
				{...contextMenu.handlers}
				onContextMenu={handleContextMenu}
				onMouseEnter={handleCardMouseEnter}
				onMouseLeave={handleCardMouseLeave}
				onClick={handleClick}
				className={`group relative flex ${epic || hasLineage ? "min-h-16" : "h-16"} min-w-0 items-stretch overflow-hidden rounded-lg border bg-raised/70 text-left transition-[transform,box-shadow,background-color,border-color,opacity,filter] duration-150 ease-out hover:-translate-y-px hover:bg-raised-hover hover:shadow-card-hover ${
					isDraft ? "border-dashed border-edge-active" : isCoordinator ? "border-dashed border-success/60" : task.taskType === "board-cleanup" ? "border-dashed task-card-board-cleanup" : "border-edge"
				} ${isActive || isCompleted || isCancelled ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"} ${
					isCompleting || isShuttingDown ? "pointer-events-none grayscale opacity-40" : isPreparing ? "opacity-60" : isDisabled ? "pointer-events-none opacity-50" : isHibernated || isAgentless ? "task-card-idle grayscale opacity-60" : ""
				}`}
				style={needsInput ? {
					background: `linear-gradient(90deg, ${statusColors["user-questions"]}18, ${statusColors["user-questions"]}08)`,
					borderColor: `${statusColors["user-questions"]}70`,
				} : undefined}
			>
				<div aria-hidden="true" className="w-0.5 flex-shrink-0" style={{ background: railColor }} />
				{bellCount > 0 && (
					<span className="absolute left-1 top-1 z-10 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red-500 px-0.5 text-nano font-bold leading-none text-white shadow-[0_2px_6px_rgb(239_68_68_/_0.45)]">
						{bellCount > 9 ? "9+" : bellCount}
					</span>
				)}
				<button
					ref={statusMenu.triggerRef}
					type="button"
					onClick={statusMenu.toggle}
					disabled={isDisabled || isHibernated}
					aria-label={`${blocked ? t("task.blocked") : activeCol?.name ?? task.status}. ${t("task.moveTo")}`}
					data-testid="task-card-rail"
					className="flex w-7 flex-shrink-0 items-center justify-center text-fg-3 transition-[filter,transform] hover:brightness-125 motion-safe:active:scale-[0.96] disabled:opacity-50"
				>
					{blocked ? <span aria-hidden="true" style={{ color: railColor }}>Ⅱ</span> : activeCol ? (
						<span className="h-3 w-3 rounded-full" style={{ background: railColor, boxShadow: `0 0 6px ${railColor}60` }} />
					) : (
						<PipelineRing status={task.status} size="compact" tooltip={false} />
					)}
				</button>

				<div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-1 pr-1.5">
					{epic && (
						<div className="flex min-w-0">
							<EpicChip epic={epic} testId="task-card-epic" onClick={onFilterByEpic ? (e) => { e.stopPropagation(); onFilterByEpic(epic); } : undefined} />
						</div>
					)}
					<div className="flex min-w-0 items-start gap-1.5">
						{compactStateBadge && (
							<span className={`max-w-24 flex-shrink-0 truncate rounded border border-dashed px-1 py-px text-nano font-semibold uppercase tracking-[0.05em] ${compactStateBadge.className}`}>
								{compactStateBadge.label}
							</span>
						)}
						{task.scratch && <span className="flex-shrink-0 font-mono text-nano text-fg-3" title={t("task.scratchSession")}>&gt;_</span>}
						<div className="relative min-w-0 flex-1">
							<span
								data-testid="task-card-title"
								onClick={handleTitleClick}
								className="line-clamp-2 break-words text-xs font-semibold leading-snug text-fg streamer-private"
							>
								{displayTitle}
							</span>
							{/* Floats over the title's end instead of reserving width it only uses on hover;
							    click-through while hidden so a stray click cannot hit an invisible action. */}
							{((isTodo && !isDraft) || canQuickComplete || showDismissButton) && (
								<div
									data-testid="task-card-hover-actions"
									className="pointer-events-none absolute -top-0.5 right-0 flex items-center rounded bg-elevated opacity-0 shadow-popover transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
								>
									{isTodo && !isDraft && (
										<button
											type="button"
											onClick={(event) => { event.stopPropagation(); onLaunchVariants(task, "in-progress"); }}
											aria-label={t("task.run")}
											className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-success transition-[background-color,transform] hover:bg-success/15 motion-safe:active:scale-[0.96]"
										>
											<svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24"><path d="M6 4.5v15l12-7.5z" /></svg>
										</button>
									)}
									{canQuickComplete && (
										<button
											type="button"
											onClick={handleQuickComplete}
											disabled={quickCompleting}
											aria-label={t("pipeline.completeTooltip")}
											className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-success transition-[background-color,transform] hover:bg-success/15 motion-safe:active:scale-[0.96]"
										>
											{quickCompleting ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-success/30 border-t-success" /> : <span aria-hidden="true">✓</span>}
										</button>
									)}
									{showDismissButton && (
										<button
											type="button"
											onClick={handleDismiss}
											aria-label={isCancelled ? t("task.delete") : t("task.cancel")}
											className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-fg-muted transition-[color,background-color,transform] hover:bg-danger/15 hover:text-danger motion-safe:active:scale-[0.96]"
										>
											×
										</button>
									)}
								</div>
							)}
						</div>
						<PriorityBadge priority={task.priority} onChange={handleSetPriority} className="flex-shrink-0" />
					</div>
					{lineage && <LineageCluster lineage={lineage} />}
					<div data-testid="task-card-identity" className="flex min-w-0 items-center gap-1.5 overflow-hidden font-mono text-nano text-fg-muted">
						<span className="flex-shrink-0 text-accent/70">#{task.seq}</span>
						{showProjectMark && (
							<span
								data-testid="task-card-project-mark"
								className="max-w-[35%] shrink-0 truncate font-sans font-semibold text-fg-3"
								title={projectDisplayName(project, t("ops.boardName"))}
							>
								{projectDisplayName(project, t("ops.boardName"))}
							</span>
						)}
						<NativeBackendMark task={task} className="h-3 w-3 flex-shrink-0" testId="task-card-native-backend" />
						<ForeignCodeMark task={task} className="h-3 w-3 flex-shrink-0" testId="task-card-foreign-code" />
						<span className="min-w-0 truncate">{configLabel || "—"}</span>
						{variantDots}
						{(gitSignals.length > 0 || runSignals.length > 0 || timeSignals.length > 0) && (
							<div data-testid="task-card-signals" className="ml-auto flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
								{prBadges}
								{reviewedPr && <ReviewedPrLink pr={reviewedPr} testId={`task-card-reviewed-pr-${task.id}`} />}
								{Children.toArray(runSignals)}
								{Children.toArray(timeSignals)}
							</div>
						)}
					</div>
				</div>

				{isMovingProp && <div className="absolute inset-0 z-20 grid place-items-center bg-base/50"><span className="h-4 w-4 animate-spin rounded-full border-2 border-fg-muted/30 border-t-accent" /></div>}
				{isPreparing && <div className="absolute inset-0 z-20 flex items-center gap-2 bg-overlay/95 px-3 text-xs text-fg"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-fg-muted/30 border-t-accent" />{preparingStageLabel}</div>}
				{isShuttingDown && <TaskShutdownOverlay />}

				{detailOpen && createPortal(
					<TaskDetailModal task={task} project={project} dispatch={dispatch} onClose={() => setDetailOpen(false)} onOpenTask={openTaskFromDialog} onLaunchVariants={onLaunchVariants} />,
					document.body,
				)}
				<StatusMenuPortal menu={statusMenu} narrow={narrow} title={t("task.moveTo")} sheetTestId="task-status-sheet">
					<TaskBlockAction task={task} dispatch={dispatch} onClose={() => setMenuOpen(false)} />
					<PipelineDropdown currentStatus={task.status} onMove={handleMove} onMoveToCustomColumn={handleMoveToCustomColumn} onDelete={isCancelled ? handleDelete : undefined} customColumns={project.customColumns} currentCustomColumnId={task.customColumnId} project={project} hideHeader />
					{hasLiveAgent && (
						<>
							<div className="mx-3 my-1 border-t border-edge-active" />
							<PipelineMenuAction icon={<ClockIcon className="h-4 w-4" />} label={t("task.sendMessageLater")} onClick={(event) => { event.stopPropagation(); setMenuOpen(false); setScheduleMsgOpen(true); }} />
						</>
					)}
				</StatusMenuPortal>
			<TaskContextMenu
				task={task}
				project={project}
				dispatch={dispatch}
				pos={contextMenu.pos}
				onClose={contextMenu.close}
				onOpenTask={openTaskFromDialog}
				onOpenDetails={() => setDetailOpen(true)}
				onShowFamily={lineage ? (lineage.onFilterByParent ?? lineage.onFilterByChildren ?? undefined) : undefined}
				testId={`card-task-menu-${task.id}`}
			/>
				{ctxMenuOpen && task.worktreePath && <OpenInMenu position={ctxMenuPos} path={task.worktreePath} taskId={task.id} onClose={() => setCtxMenuOpen(false)} />}
				{scheduleMsgOpen && createPortal(<ScheduleMessageModal task={task} project={project} dispatch={dispatch} onClose={() => setScheduleMsgOpen(false)} />, document.body)}
				{summaryPreviewPos && createPortal(
					<div data-testid="workspace-task-summary-preview" className="pointer-events-none fixed z-50 w-[22.5rem] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-edge-active bg-overlay shadow-2xl shadow-black/50" style={{ left: summaryPreviewPos.left, top: summaryPreviewPos.top }}>
						<div className="border-b border-edge px-3 py-2.5"><div className="text-nano font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("workspaceCard.fullTitle")}</div><div className="mt-1 line-clamp-3 break-words text-sm font-semibold leading-snug text-fg streamer-private">{displayTitle}</div></div>
						<div className="px-3 py-2.5"><div className="text-nano font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("workspaceCard.latestUpdate")}</div><p className={`mt-1 line-clamp-5 whitespace-pre-wrap break-words text-xs leading-relaxed ${latestUpdate ? "text-fg-2" : "italic text-fg-muted"}`}>{latestUpdate ?? t("workspaceCard.noLatestUpdate")}</p></div>
					</div>,
					document.body,
				)}
			</div>
		);
	}

	return (
		<div
			ref={cardRef}
			data-task-id={task.id}
			data-hint-id={task.id}
			data-help-id="board.task-card"
			data-tour-anchor={ACTIVE_STATUSES.includes(task.status) ? "board.running-task" : undefined}
			data-needs-input={needsInput || undefined}
				draggable={!isDisabled && !detailOpen && !isHibernated}
				onDragStart={handleDragStart}
				onDragEnd={handleDragEnd}
			{...contextMenu.handlers}
				onContextMenu={handleContextMenu}
			onMouseEnter={handleCardMouseEnter}
			onMouseLeave={handleCardMouseLeave}
			className={`group relative flex flex-col overflow-hidden glass-card rounded-xl transition-[transform,box-shadow,background-color,border-color,opacity,filter] duration-150 ease-out border ${isDraft ? "border-dashed border-edge-active" : isActiveInSplit ? "border-accent ring-2 ring-accent/70 shadow-lg shadow-accent/20" : isCoordinator ? "border-dashed task-card-coordinator" : task.taskType === "board-cleanup" ? "border-dashed task-card-board-cleanup" : "border-transparent"} ${
				isActive || isCompleted || isCancelled
					? "cursor-pointer hover:-translate-y-0.5 hover:shadow-card-hover"
					: "cursor-grab active:cursor-grabbing hover:-translate-y-0.5 hover:shadow-card-hover"
			} ${isCoordinator && !isActiveInSplit ? COORDINATOR_CARD_HALO : ""} ${isCompleting || isShuttingDown ? "grayscale opacity-40 pointer-events-none" : isPreparing ? "opacity-60" : isDisabled ? "opacity-50 pointer-events-none" : isHibernated || isAgentless ? "task-card-idle grayscale opacity-60" : ""}`}
			style={needsInput ? {
				background: `linear-gradient(${statusColors["user-questions"]}20, ${statusColors["user-questions"]}0d)`,
				borderColor: `${statusColors["user-questions"]}70`,
				boxShadow: `0 0 0 1px ${statusColors["user-questions"]}18, 0 8px 24px ${statusColors["user-questions"]}12`,
			} : undefined}
				onClick={handleClick}
				tabIndex={-1}
			>
			{/* Moving spinner overlay */}
			{isMovingProp && (
				<div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-base/40">
					<div className="w-4 h-4 border-2 border-fg-muted/30 border-t-accent rounded-full animate-spin" />
				</div>
			)}

			{/* Preparing overlay — show compact stage progress while setup work runs */}
			{isPreparing && (
				<div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-base/45 px-3 backdrop-blur-[2px]">
					<div className="w-full max-w-[15.5rem] rounded-xl border border-edge bg-overlay/95 px-3 py-2.5 shadow-xl shadow-black/30">
						<div className="flex items-center gap-2">
							<div className="w-3.5 h-3.5 border-2 border-fg-muted/30 border-t-accent rounded-full animate-spin" />
							<span className="text-micro font-semibold uppercase tracking-[0.08em] text-fg-3">
								{t("task.preparing")}
							</span>
						</div>
						<div className="mt-1.5 truncate text-sm font-medium text-fg">
							{preparingStageLabel}
						</div>
						<div
							className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-fg/10"
							role="progressbar"
							aria-label={t("task.preparing")}
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={preparingProgress}
							aria-valuetext={preparingStageLabel}
						>
							<div
								className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
								style={{ width: `${preparingProgress}%` }}
							/>
						</div>
						<div className="mt-2 flex items-center justify-end gap-2">
							{hasLongDescription && (
								<Tooltip content={t("task.showDescription")} detail={t("ttip.task.showDescription")}>
									<button
										onClick={handleShowDescription}
										className="rounded-lg border border-edge bg-elevated/90 px-2.5 py-1 text-micro text-fg-2 transition-colors hover:border-edge-active hover:text-fg"
									>
										{t("task.showDescription")}
									</button>
								</Tooltip>
							)}
							<Tooltip content={t("task.cancel")} detail={t("ttip.task.cancel")}>
								<button
									onClick={handleCancelPreparation}
									disabled={cancellingPreparation}
									className="rounded-lg border border-danger/50 bg-danger/10 px-2.5 py-1 text-micro text-danger transition-colors hover:border-danger hover:bg-danger/15 disabled:cursor-not-allowed disabled:opacity-60"
								>
									{t("task.cancel")}
								</button>
							</Tooltip>
						</div>
					</div>
				</div>
			)}

			{/* Shared teardown feedback used by the active-task surfaces too. */}
			{isShuttingDown && <TaskShutdownOverlay />}

			{/* LIFECYCLE — a 3px status strip on the top edge. The rail below no longer
			    reaches the top corner, and without this the card's column stops being
			    readable while scanning a column from the top. */}
			<div
				data-testid="task-card-status-strip"
				aria-hidden="true"
				className="h-[3px] w-full flex-shrink-0"
				style={{ background: railColor }}
			/>

			{/* ROLE — an opaque band names a coordinator / board-cleanup task by silhouette. */}
			{role && (
				<TaskRoleBand role={role} childCount={lineage?.childCount} onFilterByChildren={lineage?.onFilterByChildren ?? undefined} />
			)}

			{/* IDENTITY — one line, full card width: which task is this and who runs it.
			    Full width is the point: the rail starts a row lower so the agent and
			    config string get the whole card instead of 182px next to a rail. */}
				<div
					ref={identityRef}
					data-testid="task-card-identity"
					className={`flex min-w-0 items-center gap-1.5 border-b border-edge pl-1.5 pr-2.5 ${compact ? "py-1" : "py-1.5"}`}
			>
				<PriorityBadge priority={task.priority} onChange={handleSetPriority} />
				<span className="flex-shrink-0 font-mono text-micro font-semibold text-accent">
					#{task.seq}
					{variantFraction && (
						<Tooltip content={t("task.attempt", { n: String(task.variantIndex) })} detail={t("ttip.task.siblings")}>
							<span className="ml-0.5 font-normal text-accent/60">{variantFraction}</span>
						</Tooltip>
					)}
				</span>
				{agent && hasLauncherIcon && <AgentLauncherBadge agent={agent} />}
				{/* No launcher icon means the agent is unidentifiable from the glyph
				    alone, so its name has to be spelled out. */}
				{agent && !hasLauncherIcon && (
					<span className="flex-shrink-0 font-mono text-dense font-medium text-accent/80">{agent.name}</span>
				)}
				{configLabel && (
					// The config string is the one header item allowed to clip, so it is
					// also the one that needs the full value back on hover — but only
					// when it is actually clipped.
					<Tooltip content={configLabel} disabled={!configTruncated}>
						<span
							ref={configRef}
							data-testid="task-card-config"
							className="min-w-[3rem] flex-1 truncate font-mono text-dense font-medium text-accent/80"
						>
							{configLabel}
						</span>
					</Tooltip>
				)}
				{drift && (
					<Tooltip
						content={t("task.liveConfig", { live: driftLabel })}
						detail={t("task.liveConfigDetail", { launched: configLabel })}
					>
						<span
							data-testid="task-card-live-config"
							className="max-w-[50%] flex-shrink-0 truncate font-mono text-dense font-medium text-fg-2"
						>
							<span aria-hidden="true">{"→ "}</span>{driftLabel}
						</span>
					</Tooltip>
				)}
				{variantDots}
				{/* Only when there is no config to absorb the slack — otherwise a spacer
				    would starve the string this full-width header exists for. */}
				{!configLabel && <div className="flex-1" />}
				{task.scratch && (
					<Tooltip content={t("task.scratchSession")}>
						<span className="flex-shrink-0 text-fg-3" style={{ fontFamily: "'JetBrainsMono Nerd Font Mono'" }}>
							{"\u{F018D}"}
						</span>
					</Tooltip>
				)}
				{task.automationId && (
					<Tooltip content={t("task.automationRun")}>
						<span className="flex-shrink-0 text-fg-3" style={{ fontFamily: "'JetBrainsMono Nerd Font Mono'" }}>
							{"\u{F0150}"}
						</span>
					</Tooltip>
				)}
				{task.keepAlive?.enabled && (
					<Tooltip
						content={
							task.keepAlive.status === "gave-up"
								? (task.keepAlive.gaveUpReason
									? `${t("task.keepAliveGaveUp")} — ${task.keepAlive.gaveUpReason}`
									: t("task.keepAliveGaveUp"))
								: task.keepAlive.status === "reviving"
									? t("task.keepAliveReviving")
									: t("task.keepAliveWatching")
						}
					>
						<span
							aria-hidden
							data-testid="task-card-keep-alive"
							className={`flex-shrink-0 ${task.keepAlive.status === "gave-up" ? "text-danger" : "text-accent"}${task.keepAlive.status === "reviving" ? " motion-safe:animate-pulse" : ""}`}
							style={{ fontFamily: "'JetBrainsMono Nerd Font Mono'" }}
						>
							{"\u{F0450}"}
						</span>
					</Tooltip>
				)}
				<NativeBackendMark task={task} className="w-3.5 h-3.5 flex-shrink-0" testId="task-card-native-backend" />
				<ForeignCodeMark task={task} className="w-3.5 h-3.5 flex-shrink-0" testId="task-card-foreign-code" />
				<CompletionOfferMark task={task} testId="task-card-completion-offer" />
				{/* A PR review is an ordinary task with a job, so it is named and not
				    boxed — no band, nothing that competes with a role. */}
				{task.taskType === "pr-review" && (
					<Tooltip content={t("task.prReviewBadge")} detail={t("task.prReviewHint")}>
						<span
							data-testid="task-card-pr-review-badge"
							className="flex-shrink-0 text-dense font-semibold uppercase tracking-[0.06em] text-fg-3"
						>
							{t("task.prReviewBadge")}
						</span>
					</Tooltip>
				)}
				{isDraft && (
					<Tooltip content={t("task.draftBadge")} detail={t("task.draftHint")}>
						<span
							data-testid="task-card-draft-badge"
							className="flex-shrink-0 rounded border border-dashed border-edge-active px-1.5 py-0.5 text-dense font-semibold uppercase tracking-[0.06em] text-fg-3"
						>
							{t("task.draftBadge")}
						</span>
					</Tooltip>
				)}
				{isHibernated && (
					<Tooltip content={t("task.hibernatedBadge")} detail={t("task.hibernatedHint")}>
						<span
							data-testid="task-card-hibernated-badge"
							className="flex-shrink-0 rounded border border-dashed border-edge-active px-1.5 py-0.5 text-dense font-semibold uppercase tracking-[0.06em] text-fg-muted"
						>
							{t("task.hibernatedBadge")}
						</span>
					</Tooltip>
				)}
				{isAgentless && (
					<Tooltip content={t("task.noAgentBadge")} detail={isDisconnected ? t("task.disconnectedHint") : t("task.agentExitedHint")}>
						<span
							data-testid="task-card-no-agent-badge"
							className="task-badge-offline flex-shrink-0 rounded border border-dashed border-edge-active px-1.5 py-0.5 text-dense font-semibold uppercase tracking-[0.06em] text-fg-muted"
						>
							{t("task.noAgentBadge")}
						</span>
					</Tooltip>
				)}
				{needsInput && (
					<span
						data-testid="task-card-needs-input"
						className="flex-shrink-0 rounded border px-1.5 py-0.5 text-dense font-bold uppercase tracking-[0.05em]"
						style={{ color: statusColors["user-questions"], borderColor: `${statusColors["user-questions"]}80`, background: `${statusColors["user-questions"]}18` }}
					>
						{t("task.needsInput")}
					</span>
				)}
				{showDismissButton && (
					<Tooltip content={isCancelled ? t("task.delete") : t("task.cancel")} detail={isCancelled ? t("ttip.task.delete") : t("ttip.task.cancel")}>
						<button
							onClick={handleDismiss}
							className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md bg-fg/5 text-fg-3 opacity-0 transition-[opacity,color,background-color,transform] duration-150 ease-out group-hover:opacity-100 hover:bg-danger/15 hover:text-danger motion-safe:active:scale-[0.96]"
							aria-label={isCancelled ? t("task.delete") : t("task.cancel")}
							disabled={isDisabled}
						>
							<svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
								<path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
							</svg>
						</button>
					</Tooltip>
				)}
				<LiveTaskAgeStamps task={task} fit={ageFit} testId={`task-card-age-${task.id}`} />
			</div>

			{/* Rail + body */}
			<div className="flex min-w-0 items-stretch">
				<TaskCardRail
					status={task.status}
					blocked={blocked}
					project={project}
					customColumn={activeCol ? { name: activeCol.name, color: activeCol.color } : null}
					color={railColor}
					bellCount={bellCount}
					disabled={isDisabled || isHibernated}
					canComplete={canQuickComplete}
					completing={quickCompleting}
					onOpenMenu={statusMenu.toggle}
					onComplete={handleQuickComplete}
					canCancel={canQuickCancel}
					cancelling={quickCancelling}
					onCancel={handleQuickCancel}
					menuTriggerRef={statusMenu.triggerRef}
					touch={narrow}
					autoLabel={compact}
				/>

					<div className={`flex min-w-0 flex-1 flex-col ${compact ? "px-2 pt-1.5" : "px-3 pt-2.5"}`}>
					{/* CONTENT */}
					<div>
						{/* On a space board the card has to say which project it belongs to.
						    It sits above the title, not in the identity row: that row is the
						    most crowded on the card, and an eyebrow is read before the title,
						    so a column groups itself by project while scanning. */}
						{showProjectMark && (
							<div
								data-testid="task-card-project-mark"
								className="truncate text-dense font-semibold uppercase tracking-[0.07em] text-fg-3"
								title={projectDisplayName(project, t("ops.boardName"))}
							>
								{projectDisplayName(project, t("ops.boardName"))}
							</div>
						)}
						{epic && (
							<div className="mb-1 flex min-w-0">
								<EpicChip
									epic={epic}
									testId="task-card-epic"
									onClick={onFilterByEpic ? (e) => { e.stopPropagation(); onFilterByEpic(epic); } : undefined}
								/>
							</div>
						)}
						<div
							data-testid="task-card-title"
							className={`text-sm font-medium text-fg ${compact ? "truncate whitespace-nowrap leading-snug" : "line-clamp-3 break-words leading-relaxed"} ${isTodo ? "cursor-pointer hover:text-fg-2" : ""}`}
							onClick={handleTitleClick}
							title={isTodo && hasLongDescription ? task.description : undefined}
						>
							{displayTitle}
						</div>
						{/* A coordinator's created count lives in its role band, so it is stated once. */}
						{lineage && <LineageCluster lineage={isCoordinator ? { ...lineage, childCount: 0 } : lineage} />}
						{launchFailedText && (
							<div
								role="alert"
								className="mt-2 flex items-start gap-1.5 rounded-lg border border-danger/30 bg-danger/10 px-2 py-1.5 text-xs text-danger"
							>
								<span
									className="mt-0.5 flex-shrink-0 leading-none"
									style={{ fontFamily: "'JetBrainsMono Nerd Font Mono'" }}
								>
									{""}
								</span>
								{/* A recognized failure is short and ends in the advice to act on, so it is
								    never clamped; a raw error can be pages of git output. */}
								<span
									className={`break-words ${isKnownPreparationFailure(task.preparationError) ? "whitespace-pre-line" : "line-clamp-2"}`}
									title={launchFailedText}
								>
									{launchFailedText}
								</span>
							</div>
						)}

						{/* Label chips — always rendered so "+" stays discoverable on hover */}
						{!compact && (() => {
							const projectLabels = project.labels ?? [];
							const assignedLabels = taskLabelIds
								.map((id) => projectLabels.find((l) => l.id === id))
								.filter(Boolean) as typeof projectLabels;
							const showDescriptionAffordance = hasLongDescription && !isTodo;

							if (isMobile && assignedLabels.length === 0 && !showDescriptionAffordance) return null;

							async function removeLabel(labelId: string) {
								try {
									const updated = await api.request.setTaskLabels({
										taskId: task.id,
										projectId: project.id,
										labelIds: taskLabelIds.filter((id) => id !== labelId),
									});
									dispatch({ type: "updateTask", task: updated });
								} catch {
									// ignore
								}
							}

							return (
								<div className="mt-2 flex min-h-[1.125rem] items-start gap-2">
								<div ref={labelRowRef} className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
									{assignedLabels.map((label) => (
										<LabelChip
											key={label.id}
											label={label}
											size="xs"
											onClick={(e) => {
												e.stopPropagation();
												setPickerOpen(true);
											}}
											onRemove={(e) => {
												e.stopPropagation();
												removeLabel(label.id);
											}}
										/>
									))}
									{!isMobile && (
										<button
											ref={pickerAnchorRef}
											type="button"
											onClick={(e) => {
												e.stopPropagation();
												setPickerOpen(true);
											}}
											className="flex flex-shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-fg-3 opacity-0 transition-[opacity,color,background-color,transform] duration-150 ease-out group-hover:opacity-70 hover:!opacity-100 hover:bg-fg/8 hover:text-fg motion-safe:active:scale-[0.96]"
										>
											<svg className="w-2.5 h-2.5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
												<path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
											</svg>
											<span className="text-dense font-medium leading-none">Add label</span>
										</button>
									)}
									{pickerOpen && (pickerAnchorRef.current ?? labelRowRef.current) && (
										<LabelPicker
											project={project}
											onCreateLabel={(name) => createProjectLabel({ project, name, dispatch, t, taskId: task.id })}
											onClose={() => setPickerOpen(false)}
											anchorEl={(pickerAnchorRef.current ?? labelRowRef.current)!}
											selectedIds={taskLabelIds}
											onToggle={toggleLabel}
										/>
									)}
								</div>
								{/* The description affordance rides the label row instead of
								    claiming a row of its own — it was ~20px on most cards. */}
								{showDescriptionAffordance && (
									<Tooltip content={t("task.showDescription")} detail={t("ttip.task.showDescription")}>
										<button
											onClick={handleShowDescription}
											aria-label={t("task.showDescription")}
											className="flex h-[1.125rem] w-[1.125rem] flex-shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-fg/8 hover:text-accent"
										>
											<svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
												<path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
											</svg>
										</button>
									</Tooltip>
								)}
								</div>
							);
						})()}
					</div>

					{/* SIGNALS + ACTIONS — one segmented bar welded to the bottom edge.
					    mt-auto is what keeps it there when the rail is the taller column. */}
					{(!compact || signalGroups.length > 0 || (isTodo && !isDraft)) && <div className={`${compact ? "-mx-2" : "-mx-3"} mt-auto border-t border-edge bg-base/50`}>
						{signalGroups.length > 0 && (
							<div
								data-testid="task-card-signals"
								className={`flex min-w-0 items-center gap-1.5 ${compact ? "flex-nowrap overflow-hidden px-2 py-1" : "flex-wrap px-2.5 py-1.5"}`}
							>
								{signalGroups.flatMap((group, i) => (i === 0 ? [group] : [<span key={`d${i}`}>{groupDivider}</span>, group]))}
							</div>
						)}
						{/* Actions get a reserved strip, so signals can never squeeze them
						    out. min-h-9 is what the 22px buttons plus their hover fill need. */}
						{(!compact || (isTodo && !isDraft)) && <div
							data-testid="task-card-action-row"
							className={`flex min-h-9 min-w-0 items-center gap-1 px-2 py-1.5 ${!compact && signalGroups.length > 0 ? "border-t border-edge" : ""}`}
						>
							{!compact && isActive && task.worktreePath && (
								<Tooltip content={t("openIn.menuTitle")} detail={t("ttip.openIn.menu")}>
									<button
										onClick={(e) => {
											e.stopPropagation();
											const rect = (e.target as HTMLElement).getBoundingClientRect();
											setCtxMenuPos({ top: rect.bottom + 4, left: rect.left });
											setCtxMenuOpen(true);
										}}
										className="task-anim flex flex-shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-accent transition-[color,background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.96] hover:bg-accent/15"
										aria-label={t("openIn.menuTitle")}
									>
										<OpenInIcon className="h-3.5 w-3.5" />
									</button>
								</Tooltip>
							)}
							{!compact && devServerControl}
							{!compact && watchButton}
							<div className="flex-1" />
							{!compact && isActive && !spawnVariantHidden && (
								<Tooltip content={t("task.addVariant")} detail={t("ttip.task.addVariant")}>
									<button
										onClick={(e) => {
											e.stopPropagation();
											preview.close();
											onAddAttempts(task);
										}}
										className="flex flex-shrink-0 items-center rounded-lg px-2 py-1 text-xs font-medium text-accent transition-[color,background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.96] hover:bg-accent/15"
										disabled={isDisabled}
									>
										{t("task.addVariant")}
									</button>
								</Tooltip>
							)}
							{/* A draft has nothing to run yet; the lifecycle machine would
							    refuse the launch anyway. */}
							{isTodo && !isDraft && (
								<Tooltip content={t("task.run")} detail={t("ttip.task.run")}>
									<button
										onClick={(e) => {
											e.stopPropagation();
											onLaunchVariants(task, "in-progress");
										}}
										className="task-anim flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-green-900/30 transition-[background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.96] hover:bg-green-500"
										disabled={isDisabled}
									>
										<PlayIcon className="h-3 w-3" />
										{t("task.run")}
									</button>
								</Tooltip>
							)}
						</div>}
					</div>}
				</div>
			</div>

			{/* Task detail modal — portal to body so it's not clipped by the card */}
			{detailOpen && createPortal(
				<TaskDetailModal
					task={task}
					project={project}
					dispatch={dispatch}
					onClose={() => setDetailOpen(false)}
					onOpenTask={openTaskFromDialog}
					onLaunchVariants={onLaunchVariants}
					navigate={navigate}
				/>,
				document.body
			)}


			{/* Status dropdown menu — bottom sheet on narrow (≥44px touch rows),
			    anchored portal + smart viewport clamping on desktop. */}
			<StatusMenuPortal menu={statusMenu} narrow={narrow} title={t("task.moveTo")} sheetTestId="task-status-sheet">
				<TaskBlockAction task={task} dispatch={dispatch} onClose={() => setMenuOpen(false)} />
				<PipelineDropdown
					currentStatus={task.status}
					onMove={handleMove}
					onMoveToCustomColumn={handleMoveToCustomColumn}
					onDelete={isCancelled ? handleDelete : undefined}
					customColumns={project.customColumns}
					currentCustomColumnId={task.customColumnId}
					project={project}
					size={narrow ? "touch" : undefined}
					hideHeader={narrow}
				/>
				{hasLiveAgent && (
					<>
						<div className="mx-3 my-1 border-t border-edge-active" />
						<PipelineMenuAction
							size={narrow ? "touch" : undefined}
							icon={<SendLaterIcon className={narrow ? "w-5 h-5" : "w-4 h-4"} />}
							label={t("task.sendMessageLater")}
							onClick={(e) => { e.stopPropagation(); setMenuOpen(false); setScheduleMsgOpen(true); }}
						/>
					</>
				)}
			</StatusMenuPortal>

			{/* Ports popover */}
			{portsPopoverOpen && ports && ports.length > 0 && createPortal(
				<div
					ref={portsPopoverRef}
					className="fixed z-50 bg-overlay rounded-xl shadow-2xl shadow-black/40 border border-edge-active py-2 min-w-[10rem] max-h-[min(24rem,calc(100vh-2rem))] overflow-y-auto overscroll-contain"
					data-testid="task-card-ports-popover"
					style={{
						top: portsPopoverPos.top,
						left: portsPopoverPos.left,
						visibility: portsPopoverVisible ? "visible" : "hidden",
					}}
					onClick={(e) => e.stopPropagation()}
				>
					<div className="px-3 py-1.5 text-dense text-fg-3 uppercase tracking-wider font-semibold">
						{t("ports.title")}
					</div>
					{ports.map((p) => (
						<button
							key={p.port}
							onClick={() => window.open(`http://localhost:${p.port}`, "_blank")}
							className="w-full text-left px-3 py-1.5 text-sm text-fg-2 hover:bg-overlay-hover hover:text-fg flex items-center gap-2.5 transition-colors"
						>
							<span className="font-mono font-bold text-accent">:{p.port}</span>
							<span className="text-fg-muted text-xs">{p.processName}</span>
						</button>
					))}
				</div>,
				document.body
			)}

			<TaskContextMenu
				task={task}
				project={project}
				dispatch={dispatch}
				pos={contextMenu.pos}
				onClose={contextMenu.close}
				onOpenTask={openTaskFromDialog}
				onOpenDetails={() => setDetailOpen(true)}
				onShowFamily={lineage ? (lineage.onFilterByParent ?? lineage.onFilterByChildren ?? undefined) : undefined}
				testId={`card-task-menu-${task.id}`}
			/>

			{/* Action-strip "Open in..." — the right-click menu is TaskContextMenu. */}
			{ctxMenuOpen && task.worktreePath && (
				<OpenInMenu
					position={ctxMenuPos}
					path={task.worktreePath}
					taskId={task.id}
					onClose={() => setCtxMenuOpen(false)}
				/>
			)}

			{scheduleMsgOpen && createPortal(
				<ScheduleMessageModal
					task={task}
					project={project}
					dispatch={dispatch}
					onClose={() => setScheduleMsgOpen(false)}
				/>,
				document.body,
			)}

			{compact && summaryPreviewPos && createPortal(
				<div
					data-testid="workspace-task-summary-preview"
					className="pointer-events-none fixed z-50 w-[22.5rem] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-edge-active bg-overlay shadow-2xl shadow-black/50"
					style={{ left: summaryPreviewPos.left, top: summaryPreviewPos.top }}
				>
					<div className="border-b border-edge px-3 py-2.5">
						<div className="text-nano font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("workspaceCard.fullTitle")}</div>
						<div className="mt-1 line-clamp-3 break-words text-sm font-semibold leading-snug text-fg streamer-private">{displayTitle}</div>
					</div>
					<div className="px-3 py-2.5">
						<div className="text-nano font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("workspaceCard.latestUpdate")}</div>
						<p className={`mt-1 line-clamp-5 whitespace-pre-wrap break-words text-xs leading-relaxed ${latestUpdate ? "text-fg-2" : "italic text-fg-muted"}`}>
							{latestUpdate ?? t("workspaceCard.noLatestUpdate")}
						</p>
					</div>
				</div>,
				document.body,
			)}

			{!compact && <TerminalPreviewPopover
				{...preview.state}
				taskId={task.id}
				projectId={project.id}
				overview={task.overview ?? null}
				userOverview={task.userOverview ?? null}
				description={task.description}
				attentionReasons={bellReasons}
				task={task}
				agents={agents}
			/>}
		</div>
	);
}

export default WorkspaceTaskCard;
