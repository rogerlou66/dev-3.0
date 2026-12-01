import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	startTunnel: vi.fn(),
	getAccessUrl: vi.fn(),
	generateQrDataUrl: vi.fn(),
	getLocalInterfaces: vi.fn(),
	resolveAccessHost: vi.fn(),
	getRemoteAccessStatus: vi.fn(),
	retryRemoteAccessServer: vi.fn(),
	getStaticCode: vi.fn<() => string | null>(),
	getSignInLink: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("../../cloudflare-tunnel", () => ({
	isTunnelBinaryAvailable: () => true,
	getTunnelState: () => "idle",
	startTunnel: mocks.startTunnel,
}));

vi.mock("../../remote-access-server", () => ({
	getAccessUrl: mocks.getAccessUrl,
	generateQrDataUrl: mocks.generateQrDataUrl,
	getLocalInterfaces: mocks.getLocalInterfaces,
	resolveAccessHost: mocks.resolveAccessHost,
	getRemoteAccessStatus: mocks.getRemoteAccessStatus,
	retryRemoteAccessServer: mocks.retryRemoteAccessServer,
	getStaticCode: mocks.getStaticCode,
	getSignInLink: mocks.getSignInLink,
}));

import { remoteAccessHandlers } from "../remote-access";

describe("remote access handler", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getRemoteAccessStatus.mockReturnValue({ running: true, port: 12478, failure: null });
		mocks.generateQrDataUrl.mockResolvedValue("data:image/png;base64,test");
		mocks.getAccessUrl.mockResolvedValue("http://127.0.0.1:12478/?token=test");
		mocks.getLocalInterfaces.mockReturnValue([]);
		mocks.resolveAccessHost.mockReturnValue("127.0.0.1");
		mocks.getStaticCode.mockReturnValue(null);
		mocks.getSignInLink.mockResolvedValue(null);
	});

	it.each([{}, { tunnel: true, host: "127.0.0.1" }])("never starts a tunnel for a QR request with %j", async (request) => {
		const { selectedHost } = await remoteAccessHandlers.getLocalRemoteAccessQR(request);

		expect(mocks.startTunnel).not.toHaveBeenCalled();
		expect(mocks.generateQrDataUrl).toHaveBeenCalledWith(selectedHost);
		expect(mocks.getAccessUrl).toHaveBeenCalledWith(selectedHost);
		expect(mocks.getSignInLink).toHaveBeenCalledWith(selectedHost);
	});

	it("rejects both legacy RPCs that could start the dashboard tunnel", () => {
		expect(remoteAccessHandlers).not.toHaveProperty("getRemoteAccessQR");
		expect(remoteAccessHandlers).not.toHaveProperty("startTunnel");
	});

	it("uses the selected local interface", async () => {
		mocks.resolveAccessHost.mockReturnValue("192.168.0.1");
		mocks.getAccessUrl.mockResolvedValue("http://192.168.0.1:12478/?token=test");

		const result = await remoteAccessHandlers.getLocalRemoteAccessQR({ host: "192.168.0.1" });

		expect(mocks.resolveAccessHost).toHaveBeenCalledWith("192.168.0.1");
		expect(result.accessUrl).toBe("http://192.168.0.1:12478/?token=test");
		expect(mocks.generateQrDataUrl).toHaveBeenCalledWith("192.168.0.1");
	});

	it("reports whether a static access code is set, never the code itself", async () => {
		mocks.getStaticCode.mockReturnValue("sesame-open-up");
		const withCode = await remoteAccessHandlers.getLocalRemoteAccessQR({});
		expect(withCode.staticCodeActive).toBe(true);
		expect(JSON.stringify({ ...withCode, signInLink: null })).not.toContain("sesame-open-up");

		mocks.getStaticCode.mockReturnValue(null);
		const without = await remoteAccessHandlers.getLocalRemoteAccessQR({});
		expect(without.staticCodeActive).toBe(false);
		expect(without.signInLink).toBeNull();
	});

	it("mints no QR or sign-in links while the server is down", async () => {
		mocks.getRemoteAccessStatus.mockReturnValue({
			running: false,
			port: 0,
			failure: { port: 45999, reason: "port-in-use", message: "Is port 45999 in use?" },
		});

		const result = await remoteAccessHandlers.getLocalRemoteAccessQR({});

		expect(result.qrDataUrl).toBe("");
		expect(result.accessUrl).toBe("");
		expect(result.signInLink).toBeNull();
		expect(result.serverStatus.failure?.port).toBe(45999);
		expect(mocks.generateQrDataUrl).not.toHaveBeenCalled();
		expect(mocks.getAccessUrl).not.toHaveBeenCalled();
		expect(mocks.getSignInLink).not.toHaveBeenCalled();
	});
});
