export function syncTerminalImeAnchor(
	textarea: HTMLTextAreaElement,
	col: number,
	row: number,
	charWidth: number,
	charHeight: number,
): void {
	if (![col, row, charWidth, charHeight].every(Number.isFinite) || charWidth <= 0 || charHeight <= 0) return;
	const left = `${Math.max(0, col) * charWidth}px`;
	const top = `${Math.max(0, row) * charHeight}px`;
	if (textarea.style.left !== left) textarea.style.left = left;
	if (textarea.style.top !== top) textarea.style.top = top;
}

export function installTerminalImeInputBridge(
	textarea: HTMLTextAreaElement,
	send: (data: string) => void,
): () => void {
	let composing = false;
	let pendingKey: string | null = null;
	// ghostty-web 0.4.0 drops a punctuation or space key that ends composition;
	// replay it only after compositionend has delivered the composed text.
	const onCompositionStart = () => {
		composing = true;
		pendingKey = null;
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (!composing || event.isComposing || event.keyCode === 229 || event.key.length !== 1) return;
		pendingKey = event.key;
		event.preventDefault();
	};
	const onBeforeInput = (event: InputEvent) => {
		if (event.inputType !== "insertText" || !event.data) return;
		pendingKey = null;
		event.preventDefault();
		send(event.data);
	};
	const onCompositionEnd = () => {
		composing = false;
		const key = pendingKey;
		pendingKey = null;
		if (key) queueMicrotask(() => send(key));
	};

	textarea.addEventListener("compositionstart", onCompositionStart, { capture: true });
	textarea.addEventListener("keydown", onKeyDown, { capture: true });
	textarea.addEventListener("beforeinput", onBeforeInput, { capture: true });
	textarea.addEventListener("compositionend", onCompositionEnd, { capture: true });
	return () => {
		textarea.removeEventListener("compositionstart", onCompositionStart, { capture: true });
		textarea.removeEventListener("keydown", onKeyDown, { capture: true });
		textarea.removeEventListener("beforeinput", onBeforeInput, { capture: true });
		textarea.removeEventListener("compositionend", onCompositionEnd, { capture: true });
	};
}
