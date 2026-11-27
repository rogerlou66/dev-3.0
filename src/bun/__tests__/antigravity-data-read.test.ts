import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, Task } from "../../shared/types";
import { projectTasksFile } from "../../shared/project-storage";

const TEST_HOME = vi.hoisted(() => `${process.env.DEV3_TEST_ROOT}/antigravity-data-read`);
vi.mock("../paths", () => ({ DEV3_HOME: TEST_HOME, OPS_DIR: `${TEST_HOME}/ops` }));
vi.mock("../logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { _resetDataCaches, getProject, getTask, loadProjects, loadTasks, loadVirtualProjects, updateTask } from "../data";

const project = {
	id: "git-project", name: "builtin-antigravity", path: "/tmp/agy-read-project",
	setupScript: "", devScript: "", cleanupScript: "", defaultBaseBranch: "main", createdAt: "2026-11-01T00:00:00Z",
	labels: [], customColumns: [],
	builtinColumnAgents: { "review-by-ai": { agentId: "builtin-antigravity", configId: "antigravity-plan", prompt: "antigravity-plan" } },
	agentBinaryPaths: { "builtin-antigravity": "/custom/agy" },
} as unknown as Project;
const virtual = { ...project, id: "virtual-project", name: "antigravity-auto", kind: "virtual", path: `${TEST_HOME}/ops/manual` } as Project;

function task(id: string, projectId = project.id): Task {
	return {
		id, seq: id === "first" ? 1 : 2, projectId, title: "builtin-antigravity", description: "antigravity-plan",
		status: "todo", baseBranch: "main", worktreePath: null, branchName: null,
		agentId: "builtin-antigravity", configId: "antigravity-bypass", groupId: null, variantIndex: null,
		createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
		scheduledLaunch: { at: "2026-12-01T00:00:00Z", targetStatus: "in-progress", variants: [{ agentId: "builtin-antigravity", configId: "antigravity-auto" }] },
		sessionState: { panes: [{ paneId: "%1", agentId: "builtin-antigravity", configId: "antigravity-accept-edits" }] },
	} as unknown as Task;
}

function seed(path: string, value: unknown): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, JSON.stringify(value, null, 2));
}

function files(): string[] {
	return readdirSync(TEST_HOME, { recursive: true }).map(String).filter(path => statSync(`${TEST_HOME}/${path}`).isFile()).sort();
}

beforeEach(() => {
	rmSync(TEST_HOME, { recursive: true, force: true });
	_resetDataCaches();
	seed(`${TEST_HOME}/projects.json`, [project]);
	seed(`${TEST_HOME}/virtual-projects.json`, [virtual]);
	seed(projectTasksFile(TEST_HOME, project), [task("first"), task("second")]);
	seed(projectTasksFile(TEST_HOME, virtual), [task("first", virtual.id)]);
});
afterEach(() => { _resetDataCaches(); rmSync(TEST_HOME, { recursive: true, force: true }); });

describe("legacy Antigravity data read views", () => {
	it("maps every public read without changing persisted files, including cache hits", async () => {
		const beforeFiles = files();
		const before = new Map(beforeFiles.map(path => [path, readFileSync(`${TEST_HOME}/${path}`).toString("base64")]));
		for (let pass = 0; pass < 2; pass++) {
			for (const view of [...await loadProjects(), ...await loadVirtualProjects(), await getProject(project.id), await getProject(virtual.id)]) {
				expect(view.builtinColumnAgents?.["review-by-ai"]).toEqual({ agentId: "builtin-agy", configId: "agy-plan-neon-high", prompt: "antigravity-plan" });
				expect(view).toMatchObject({ agentBinaryPaths: { "builtin-agy": "/custom/agy" } });
				expect(view.name).toBe(view.id === project.id ? "builtin-antigravity" : "antigravity-auto");
			}
			for (const owner of [project, virtual]) {
				for (const view of [...await loadTasks(owner), await getTask(owner, "first")]) {
					expect(view).toMatchObject({
						agentId: "builtin-agy", configId: "agy-bypass-neon-high", title: "builtin-antigravity", description: "antigravity-plan",
						scheduledLaunch: { variants: [{ agentId: "builtin-agy", configId: "agy-auto-neon-high" }] },
						sessionState: { panes: [{ agentId: "builtin-agy", configId: "agy-approvals-neon-high" }] },
					});
				}
			}
		}
		expect(files()).toEqual(beforeFiles);
		for (const [path, bytes] of before) expect(readFileSync(`${TEST_HOME}/${path}`).toString("base64"), path).toBe(bytes);
	});

	it("keeps stored legacy references on sibling tasks after an unrelated user edit", async () => {
		await loadTasks(project);
		await getTask(project, "second");
		await updateTask(project, "first", { customTitle: "Edited by user" });
		const stored = JSON.parse(readFileSync(projectTasksFile(TEST_HOME, project), "utf8")) as Task[];
		for (const row of stored) {
			expect(row.agentId).toBe("builtin-antigravity");
			expect(row.configId).toBe("antigravity-bypass");
			expect(row.scheduledLaunch?.variants[0]).toMatchObject({ agentId: "builtin-antigravity", configId: "antigravity-auto" });
		}
		expect(stored.find(row => row.id === "first")?.customTitle).toBe("Edited by user");
	});
});
