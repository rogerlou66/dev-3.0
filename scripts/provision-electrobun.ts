import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
	renameSync, rmSync, utimesSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { withFileLock } from "../src/bun/file-lock";
import { resolveUserHome } from "../src/shared/user-home";
import { binaryCacheRoot } from "./electrobun-binary-cache";
import pins from "./electrobun-pinned.json";
import { fetchWithNetworkRetry } from "./network-retry";

export const PROVISION_FAILURE = 78;
type Target = keyof typeof pins.targets;

export function electrobunTarget(platform: NodeJS.Platform, arch: string): Target {
	const vendorPlatform = platform === "win32" ? "win" : platform;
	// The Windows CLI itself is x64 and targets x64, including under ARM emulation.
	const target = platform === "win32" && arch === "arm64" ? "win-x64" : `${vendorPlatform}-${arch}`;
	if (!Object.prototype.hasOwnProperty.call(pins.targets, target)) throw new Error(`No verified Electrobun toolchain for ${platform}/${arch}`);
	return target as Target;
}

function sha256(bytes: Uint8Array | string): string {
	return createHash("sha256").update(bytes).digest("hex");
}

export function verifyArchive(bytes: Uint8Array, expected: string): void {
	if (sha256(bytes) !== expected) throw new Error("Archive SHA-256 does not match the repository pin");
}

// Hash sorted POSIX relative paths and the SHA-256 of each file. Symlinks and special files are not in the release archives.
function contentDigest(path: string): string | undefined {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return;
	if (stat.isFile()) return sha256(readFileSync(path));
	if (!stat.isDirectory()) return;
	const rows: string[] = [];
	function visit(dir: string, prefix: string): boolean {
		const children = readdirSync(dir, { withFileTypes: true });
		if (!children.length) return false;
		for (const child of children) {
			const name = prefix + child.name;
			const file = join(dir, child.name);
			if (child.isFile()) rows.push(`${name}\0${sha256(readFileSync(file))}\n`);
			else if (!child.isDirectory() || !visit(file, name + "/")) return false;
		}
		return true;
	}
	return visit(path, "") ? sha256(rows.sort().join("")) : undefined;
}

export interface Artifact {
	live: string;
	cache: string;
	digest: string;
	url: string;
	archive: string;
	member?: string;
	runtime?: boolean;
}

function extract(bytes: Uint8Array, dir: string, artifact: Artifact): string {
	verifyArchive(bytes, artifact.archive);
	const isZip = artifact.runtime;
	const archive = isZip ? "download.zip" : "download.tar.gz";
	writeFileSync(join(dir, archive), bytes);
	const unpacked = join(dir, "unpacked");
	mkdirSync(unpacked);
	if (isZip && process.platform !== "win32") {
		execFileSync("unzip", ["-q", archive, "-d", "unpacked"], { cwd: dir });
	} else {
		const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
		execFileSync(tar, ["-xf", archive, "-C", "unpacked"], { cwd: dir, env: { ...process.env, COPYFILE_DISABLE: "1" } });
	}
	if (!artifact.runtime) return artifact.member ? join(unpacked, artifact.member) : unpacked;
	const runtime = join(dir, "runtime");
	mkdirSync(runtime);
	const binary = join(runtime, process.platform === "win32" ? "bun.exe" : "bun");
	renameSync(join(unpacked, artifact.member!), binary);
	if (process.platform !== "win32") chmodSync(binary, 0o755);
	writeFileSync(join(runtime, ".bun-version"), pins.bunVersion);
	return runtime;
}

// Work in a private sibling so a failed download or interrupted copy never publishes partial binaries.
async function install(target: string, expected: string, source: (staging: string) => Promise<string>): Promise<void> {
	mkdirSync(dirname(target), { recursive: true });
	const staging = mkdtempSync(join(dirname(target), ".verified-"));
	try {
		const prepared = await source(staging);
		if (contentDigest(prepared) !== expected) throw new Error(`Extracted contents failed verification for ${target}`);
		await withFileLock(target, async () => {
			if (contentDigest(target) === expected) return;
			const previous = join(staging, "previous");
			const replacing = !!lstatSync(target, { throwIfNoEntry: false });
			if (replacing) renameSync(target, previous);
			try {
				renameSync(prepared, target);
			} catch (error) {
				if (replacing) renameSync(previous, target);
				throw error;
			}
		}, { staleThreshold: 120_000 });
	} finally {
		rmSync(staging, { recursive: true, force: true });
	}
}

// A concurrent unsigned build may already be reading this verified tree. Publish patched files
// with individual atomic renames so Electrobun never sees a missing core binary and starts its downloader.
function prepareSignedCore(core: string, original: string, fixed: string) {
	if (contentDigest(core) === fixed) return;
	const staging = mkdtempSync(join(dirname(core), ".headerpad-"));
	try {
		const prepared = join(staging, "core");
		cpSync(core, prepared, { recursive: true });
		if (contentDigest(prepared) !== original) throw new Error("Electrobun core changed before headerpad repair");
		execFileSync(process.execPath, [resolve(import.meta.dir, "fix-macho-headerpad.ts"), "fix", prepared], { stdio: "inherit" });
		if (contentDigest(prepared) !== fixed) throw new Error("Headerpad repair differs from the reviewed core");
		for (const entry of readdirSync(prepared, { withFileTypes: true })) {
			const file = join(prepared, entry.name);
			const live = join(core, entry.name);
			if (entry.isFile() && contentDigest(file) !== contentDigest(live)) renameSync(file, live);
		}
		if (contentDigest(core) !== fixed) throw new Error("Could not install verified headerpad repair");
	} finally {
		rmSync(staging, { recursive: true, force: true });
	}
}

export async function provisionArtifact(artifact: Artifact): Promise<void> {
	const liveOK = contentDigest(artifact.live) === artifact.digest;
	let cachedOK = false;
	try {
		cachedOK = contentDigest(artifact.cache) === artifact.digest;
	} catch (error) {
		console.warn(`[electrobun] Could not read optional machine cache: ${error}`);
	}
	const copy = (source: string) => async (staging: string) => {
		const destination = join(staging, "copy");
		cpSync(source, destination, { recursive: true });
		return destination;
	};
	if (!liveOK) {
		await install(artifact.live, artifact.digest, cachedOK ? copy(artifact.cache) : async (staging) => {
			console.log(`Fetching verified build dependency ${artifact.url}`);
			const response = await fetchWithNetworkRetry(artifact.url);
			if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} for ${artifact.url}`);
			return extract(new Uint8Array(await response.arrayBuffer()), staging, artifact);
		});
	}
	if (!cachedOK) {
		try {
			await install(artifact.cache, artifact.digest, copy(artifact.live));
		} catch (error) {
			console.warn(`[electrobun] Could not populate optional machine cache: ${error}`);
		}
	}
}

// Only prune version directories that contain this cache's actual layout; the root can be user-specified.
function retainRecentVersions(cache: string, version: string, kind: "electrobun" | "bun-override") {
	const root = join(cache, kind);
	const current = join(root, version);
	try {
		if (!lstatSync(current, { throwIfNoEntry: false })?.isDirectory()) return;
		const now = new Date();
		utimesSync(current, now, now);
		const versions = readdirSync(root, { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(entry.name))
			.map((entry) => join(root, entry.name))
			.filter((dir) => readdirSync(dir, { withFileTypes: true }).some((host) => {
				if (!host.isDirectory() || !/^(darwin|macos|linux|win32|win)-(arm64|x64)$/.test(host.name)) return false;
				const hostDir = join(dir, host.name);
				if (kind === "bun-override") return lstatSync(join(hostDir, ".bun-version"), { throwIfNoEntry: false })?.isFile();
				const cli = host.name.startsWith("win") ? "electrobun.exe" : "electrobun";
				return lstatSync(join(hostDir, "bin", cli), { throwIfNoEntry: false })?.isFile();
			}))
			.map((dir) => ({ dir, used: lstatSync(dir).mtimeMs }))
			.sort((a, b) => b.used - a.used);
		for (const { dir } of versions.filter((v) => v.dir !== current).slice(2)) rmSync(dir, { recursive: true, force: true });
	} catch (error) {
		console.warn(`[electrobun] Could not maintain optional machine cache: ${error}`);
	}
}

export async function provisionElectrobun(fixHeaderpad = false) {
	const project = process.cwd();
	let dir = project;
	while (!lstatSync(join(dir, "node_modules/electrobun/package.json"), { throwIfNoEntry: false })) {
		if (dir === dirname(dir)) throw new Error("Install the locked electrobun package before building");
		dir = dirname(dir);
	}
	const modules = join(dir, "node_modules");
	const pkg = join(modules, "electrobun");
	const version = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
	if (version !== pins.electrobunVersion) throw new Error(`Electrobun ${version} has no reviewed pins`);
	const { build } = (await import(pathToFileURL(resolve(project, "electrobun.config.ts")).href)).default;
	const platform = process.platform === "darwin" ? "mac" : process.platform === "win32" ? "win" : "linux";
	if (build.bunVersion !== pins.bunVersion || build.bunnyBun || build[platform]?.bundleCEF || build[platform]?.bundleWGPU) {
		throw new Error("Electrobun build config requests an unpinned runtime");
	}
	const target = electrobunTarget(process.platform, process.arch);
	const pin = pins.targets[target];
	const dist = target.replace(/^darwin-/, "macos-");
	const ext = process.platform === "win32" ? ".exe" : "";
	const cache = binaryCacheRoot(process.env, process.platform, resolveUserHome());
	const ebCache = join(cache, "electrobun", version, `${process.platform}-${process.arch}`);
	const release = `https://github.com/blackboardsh/electrobun/releases/download/v${version}`;
	const cli = join("bin", "electrobun" + ext);
	const core = "dist-" + dist;
	const runtime = "bun" + ext;
	const runtimeDigest = sha256(`.bun-version\0${sha256(pins.bunVersion)}\n${runtime}\0${pin.bun.binary}\n`);
	const cliPath = join(pkg, cli);
	const coreDir = join(pkg, core);
	await provisionArtifact({
		live: cliPath, cache: join(ebCache, cli), digest: pin.cli.binary,
		url: `${release}/electrobun-cli-${target}.tar.gz`, archive: pin.cli.archive, member: "electrobun" + ext,
	});
	const provisionCore = async () => {
		const fixed = "signedBuildTree" in pin.core ? pin.core.signedBuildTree : undefined;
		if (fixed && fixed !== pin.core.tree && contentDigest(coreDir) === fixed) return;
		await provisionArtifact({
			live: coreDir, cache: join(ebCache, core), digest: pin.core.tree,
			url: `${release}/electrobun-core-${target}.tar.gz`, archive: pin.core.archive,
		});
		if (fixHeaderpad && fixed && fixed !== pin.core.tree) prepareSignedCore(coreDir, pin.core.tree, fixed);
	};
	// Intel macOS has two valid trees. Keep other provisioners from mistaking a headerpad repair
	// in progress for cache corruption. Other hosts publish just one immutable version.
	if (target === "darwin-x64") await withFileLock(coreDir + ".provision", provisionCore, { timeout: 300_000, staleThreshold: 600_000 });
	else await provisionCore();
	await provisionArtifact({
		live: join(modules, ".electrobun-cache", "bun-override", dist), cache: join(cache, "bun-override", pins.bunVersion, dist),
		digest: runtimeDigest, archive: pin.bun.archive, runtime: true, member: `${pin.bun.asset.slice(0, -4)}/${runtime}`,
		url: `https://github.com/oven-sh/bun/releases/download/bun-v${pins.bunVersion}/${pin.bun.asset}`,
	});
	retainRecentVersions(cache, version, "electrobun");
	retainRecentVersions(cache, pins.bunVersion, "bun-override");
	return { cliPath, coreDir };
}

if (import.meta.main) {
	try {
		await provisionElectrobun();
	} catch (error) {
		console.error("[electrobun] Provisioning failed:", error);
		process.exitCode = PROVISION_FAILURE;
	}
}
