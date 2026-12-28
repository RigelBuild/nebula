/** Whether `serve` disables its background token refresher. */
export function resolveDisableRefresher(
	disableRefresher: boolean | undefined,
	env: NodeJS.ProcessEnv = process.env,
): boolean {
	return disableRefresher === true || env.OMP_AUTH_BROKER_DISABLE_REFRESHER === "1";
}
