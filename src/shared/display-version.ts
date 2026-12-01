/**
 * The version people see: the upstream version plus the build commit's `YYYYMMDD.HHMM`,
 * e.g. `1.65.2-20261201.1058`. Machine checks (bundle Info.plist, `dev3 doctor`, launch
 * downgrade guard) keep the plain version, whose numeric parsers would misread a suffix.
 */
export function displayVersion(version: string, commitStamp: string): string {
	return commitStamp ? `${version}-${commitStamp}` : version;
}
