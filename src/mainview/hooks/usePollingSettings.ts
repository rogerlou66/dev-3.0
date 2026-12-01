import { useEffect, useState } from "react";
import { api } from "../rpc";
import type { GlobalSettings } from "../../shared/types";
import { resolvePolling } from "../../shared/polling-settings";
import { getCachedGlobalSettings } from "../global-settings-cache";

function pollingSnapshot(settings: GlobalSettings | null) {
	return { ...resolvePolling(settings), ready: settings !== null };
}

/** Settings pushes take precedence over a slower initial read. */
export function usePollingSettings() {
	const [polling, setPolling] = useState(() => pollingSnapshot(getCachedGlobalSettings()));

	useEffect(() => {
		let acceptInitialRead = true;
		const cached = getCachedGlobalSettings();
		if (cached) {
			setPolling(pollingSnapshot(cached));
		} else {
			Promise.resolve()
				.then(() => api.request.getGlobalSettings())
				.then((settings) => {
					if (acceptInitialRead && settings) setPolling(pollingSnapshot(settings));
				})
				.catch(() => {});
		}
		function onUpdated(e: Event) {
			acceptInitialRead = false;
			setPolling(pollingSnapshot((e as CustomEvent<GlobalSettings>).detail));
		}
		window.addEventListener("rpc:globalSettingsUpdated", onUpdated);
		return () => {
			acceptInitialRead = false;
			window.removeEventListener("rpc:globalSettingsUpdated", onUpdated);
		};
	}, []);

	return polling;
}
