const EDGE_WIDTH_PX = 40;
const AXIS_SLOP_PX = 8;
const CLOSE_DISTANCE_PX = 72;
const HORIZONTAL_BIAS = 1.4;

// Ghostty's terminal container is contenteditable too. Its canvas participates
// in the edge gesture, while text fields and other controls keep their touches.
const CONTROL = [
	'button, a[href], input, select, textarea, [role="button"]',
	'[contenteditable]:not([contenteditable="false"]):not([data-terminal="true"])',
].join(",");

export function installWorkspaceSwipeBack(dialog: HTMLElement, onClose: () => void): () => void {
	let start: { x: number; y: number } | null = null;
	let claimed = false;

	function reset() {
		start = null;
		claimed = false;
	}

	function onStart(event: TouchEvent) {
		reset();
		const target = event.target;
		if (event.touches.length !== 1 || !(target instanceof Element)) return;
		if (target.closest('[role="dialog"]') !== dialog || target.closest(CONTROL)) return;

		const touch = event.touches[0];
		const inTitleBar = target.closest("header")?.parentElement === dialog;
		if (!inTitleBar && touch.clientX - dialog.getBoundingClientRect().left > EDGE_WIDTH_PX) return;
		start = { x: touch.clientX, y: touch.clientY };
	}

	function onMove(event: TouchEvent) {
		if (!start) return;
		if (event.touches.length !== 1 || !event.cancelable) return reset();

		if (!claimed) {
			const dx = event.touches[0].clientX - start.x;
			const dy = Math.abs(event.touches[0].clientY - start.y);
			if (Math.max(Math.abs(dx), dy) <= AXIS_SLOP_PX) return;
			if (dx <= dy * HORIZONTAL_BIAS) return reset();
			claimed = true;
		}
		event.preventDefault();
		event.stopPropagation();
	}

	function onEnd(event: TouchEvent) {
		if (start && claimed && event.cancelable && event.touches.length === 0 && event.changedTouches.length === 1) {
			event.preventDefault();
			event.stopPropagation();
			const touch = event.changedTouches[0];
			const dx = touch.clientX - start.x;
			const dy = Math.abs(touch.clientY - start.y);
			if (dx >= CLOSE_DISTANCE_PX && dx > dy * HORIZONTAL_BIAS) onClose();
		}
		reset();
	}

	// Capture on the dialog so a claimed swipe reaches neither the pane carousel
	// nor the terminal. Portalled sheets receive their own native event stream.
	dialog.addEventListener("touchstart", onStart, { capture: true, passive: true });
	dialog.addEventListener("touchmove", onMove, { capture: true, passive: false });
	dialog.addEventListener("touchend", onEnd, { capture: true, passive: false });
	dialog.addEventListener("touchcancel", reset, true);
	return () => {
		dialog.removeEventListener("touchstart", onStart, true);
		dialog.removeEventListener("touchmove", onMove, true);
		dialog.removeEventListener("touchend", onEnd, true);
		dialog.removeEventListener("touchcancel", reset, true);
	};
}
