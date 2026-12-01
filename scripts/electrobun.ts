import { PROVISION_FAILURE, provisionElectrobun } from "./provision-electrobun";
import { type AttemptResult, ciWarning, retryOnNetworkFailure } from "./network-retry";
import { stripPowerShell7ModulePathsInPlace } from "./windows-powershell-env";

/** Enough for the CLI's final error and its stack; the network line is always near the end. */
const TAIL_BYTES = 64 * 1024;

async function tee(stream: ReadableStream<Uint8Array>, sink: NodeJS.WriteStream, tail: { text: string }): Promise<void> {
	const decoder = new TextDecoder();
	for await (const chunk of stream) {
		sink.write(chunk);
		tail.text = (tail.text + decoder.decode(chunk, { stream: true })).slice(-TAIL_BYTES);
	}
}

async function runOnce(cliPath: string): Promise<AttemptResult> {
	const child = Bun.spawn([cliPath, ...process.argv.slice(2)], {
		stdin: "inherit",
		stdout: "pipe",
		stderr: "pipe",
		env: process.env,
	});
	const tail = { text: "" };
	await Promise.all([tee(child.stdout, process.stdout, tail), tee(child.stderr, process.stderr, tail)]);
	return { exitCode: (await child.exited) ?? 1, output: tail.text };
}

stripPowerShell7ModulePathsInPlace("electrobun");
let cliPath: string;
try {
	const signing = process.platform === "darwin" && process.argv[2] === "build" && !!process.env.ELECTROBUN_DEVELOPER_ID;
	({ cliPath } = await provisionElectrobun(signing));
} catch (error) {
	console.error("[electrobun] Provisioning failed:", error);
	process.exit(PROVISION_FAILURE);
}

if (process.argv[2] === "dev") {
	const child = Bun.spawn([cliPath, ...process.argv.slice(2)], {
		stdin: "inherit", stdout: "inherit", stderr: "inherit",
	});
	process.exit(await child.exited);
}
const exitCode = await retryOnNetworkFailure("electrobun", () => runOnce(cliPath), {
	sleep: (ms) => Bun.sleep(ms),
	warn: (message) => console.log(ciWarning(message)),
});
process.exit(exitCode);
