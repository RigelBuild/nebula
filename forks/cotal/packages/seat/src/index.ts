export {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  GRACE_MS,
  MAX_SOCKET_PATH,
  PROTOCOL_VERSION,
  SCROLLBACK_ROWS,
  UNATTENDED_MS,
  assertSocketPathFits,
  unattendedMs,
  unsupportedTransport,
} from "./protocol.js";
export { launchSeat, loadSeat, RUN_MARKER_FLAG, runMarker, runMarkerOf, type LaunchSeatOpts, type SeatLaunchSpec } from "./launcher.js";
export { adoptSeat, adoptSeatSync, type SeatHandle, type SeatAttachSession } from "./handle.js";
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
export { assertSeatId, bootToken, exitPath, fencePath, processStartToken, processStatFields, readRecord, readSeatFileNoFollow, recordPath, seatId, socketPath, type SeatRecord } from "./record.js";
export { ptyNativePath, spawnPinned, type ChildHandle, type PinnedPty } from "./pty.js";
export { censusCustodians, checkSeatRelease, drainSeats, identityVerdict, reapSeat, removeSeatCustody, sealSeatLaunch, type CustodianSighting, type SeatInventoryEntry, type SeatReapEvidence, type SeatReapOpts, type SeatReleaseCheck, type SeatRetainReason } from "./reap.js";
export { agentCanReplace, agentPrimaryGid, CGROUP_DELEGATED_ENV, resolveCgroupBase, trustedSetpriv, seatCgroupContained, seatCgroupPath, seatCgroupPopulated, type SeatCgroup } from "./cgroup.js";
export { SeatClient } from "./client.js";
=======
export { assertSeatId, bootToken, processStartToken, processStatFields, readRecord, recordPath, seatId, socketPath, type SeatRecord } from "./record.js";
export { readHeldSeats, type HeldSeat, type HeldSeatsLimits, type HeldSeatsRead } from "./held-seats.js";
export { censusCustodians, drainSeats, identityVerdict, reapSeat, type CustodianSighting, type SeatInventoryEntry, type SeatReapEvidence } from "./reap.js";
export { stopHeldSeat, type StopHeldOutcome } from "./stop-held.js";
export { SeatClient, type ReleaseOutcome } from "./client.js";
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
export { flockExclusiveNb, peerCredentials, type PeerCredentials } from "./peercred.js";
export { connectPipe, darwinLaunchdJob, darwinUserCacheDir, execCurrentProcess, listenPipe, localPeerCredentials, lockExclusiveNb, processStartTime, windowsDirSecurity, windowsUserSid, type DarwinLaunchdJob, type DarwinLaunchdLookup, type PipeListener, type PipePeer, type PipeRefused, type WindowsAce, type WindowsDirSecurity } from "./host.js";
export { runCustodian, type CustodianLaunch } from "./custodian.js";
export { SEAT_OOM_SCORE_ADJ, preferSeatForOomKill, type OomPreference } from "./oom.js";
export { ConnectorDiagnosticReader } from "./diagnostic.js";
export { StartupConfirmGate, StartupConfirmMatcher, StartupConfirmSequence, type StartupReply, type StartupBlocker, type StartupOutcome, type StartupWatchOutcome, normalizeConfirmText, unmatchedConfirmMessage } from "./startup-confirm.js";
