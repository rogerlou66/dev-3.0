import { readFileSync } from "node:fs";
import { DEV3_HOME } from "./paths";

/** Read without importing settings: logging must not recurse through its loader. */
export function automaticCleanupEnabled(settingsFile = `${DEV3_HOME}/settings.json`): boolean {
	try {
		return JSON.parse(readFileSync(settingsFile, "utf8"))?.autoCleanupTaskHistory === true;
	} catch {
		return false;
	}
}
