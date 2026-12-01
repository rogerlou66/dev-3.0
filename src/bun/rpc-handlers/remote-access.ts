import {
	generateQrDataUrl,
	getAccessUrl,
	getLocalInterfaces,
	getRemoteAccessStatus,
	getSignInLink,
	getStaticCode,
	resolveAccessHost,
	retryRemoteAccessServer,
} from "../remote-access-server";
import type { RemoteAccessQRData } from "../../shared/types";

async function getLocalRemoteAccessQR(params: { host?: string }): Promise<RemoteAccessQRData> {
	const serverStatus = getRemoteAccessStatus();
	const selectedHost = resolveAccessHost(params?.host);
	const details = {
		interfaces: getLocalInterfaces(),
		selectedHost,
		staticCodeActive: getStaticCode() !== null,
		serverStatus,
	};

	// A failed listener has port 0. Return the bind failure instead of minting a dead link.
	if (!serverStatus.running) return { ...details, qrDataUrl: "", accessUrl: "", signInLink: null };

	return {
		...details,
		qrDataUrl: await generateQrDataUrl(selectedHost),
		accessUrl: await getAccessUrl(selectedHost),
		signInLink: await getSignInLink(selectedHost),
	};
}

export const remoteAccessHandlers = {
	getLocalRemoteAccessQR,
	getRemoteAccessStatus,
	retryRemoteAccess: retryRemoteAccessServer,
};
