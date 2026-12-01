import { join } from "node:path";

const CACHE_DIR_NAME = "dev3-electrobun";

export function binaryCacheRoot(env: Record<string, string | undefined>, platform: NodeJS.Platform, home: string): string {
	const override = env.DEV3_ELECTROBUN_CACHE_DIR?.trim();
	if (override) return override;
	if (platform === "darwin") return join(home, "Library", "Caches", CACHE_DIR_NAME);
	if (platform === "win32") return join(env.LOCALAPPDATA?.trim() || join(home, "AppData", "Local"), CACHE_DIR_NAME);
	return join(env.XDG_CACHE_HOME?.trim() || join(home, ".cache"), CACHE_DIR_NAME);
}
