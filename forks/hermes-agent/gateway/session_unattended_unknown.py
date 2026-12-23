"""Settle unattended unknown admissions and warn about unknown turns left paused."""
from __future__ import annotations

import logging

from hermes_state_keys import CRON_PRINCIPAL_ID

logger = logging.getLogger(__name__)


def is_unattended(row) -> bool:
    """True for an admission no person submitted (so nobody can be asked to resend it)."""
    principal = row.get('principal_id') or ''
    if principal == CRON_PRINCIPAL_ID or principal.startswith('automation:'):
        return True
    payload = row.get('payload') or {}
    native = payload.get('native_text_v1') or {}
    # A webhook delivery: the provider already got its 202 and nobody can be asked to resend it.
    # A Kanban card attempt (#134889 KB-8): the dispatcher's marker, committed only by
    # ``SessionAuthority.submit(_kanban_card=...)``; a card row main minted without it still pauses.
    return ('local_automation_v1' in payload or 'kanban_card_v1' in payload
            or 'automation' in native or 'webhook_delivery' in native)


def heartbeat_session(row):
    payload = row.get('payload') or {}
    native = payload.get('native_text_v1') or {}
    return ((native.get('automation') or {}).get('heartbeat')
            or (payload.get('local_automation_v1') or {}).get('heartbeat'))


def _unattended_unknown(rows):
    return [row for row in rows if row['status'] == 'unknown' and is_unattended(row)
            and not heartbeat_session(row)]


def settle_recovered_unattended(db, epoch) -> int:
    """Settle unattended unknown rows right after recovery and before any FIFO is scheduled."""
    from agent.turn_failure_copy import AUTOMATION_INTERRUPTED_NOTICE
    from gateway.session_ingress_media import release_admission_media
    from gateway.session_results import close_discarded_turn
    from hermes_state_runtime import RuntimeStoreError, _row, resolve_unknown_session_input

    with db._read_ctx() as conn:
        rows = [_row(row) for row in conn.execute(
            "SELECT * FROM session_admissions WHERE status='unknown' ORDER BY seq").fetchall()]
    settled = 0
    for row in _unattended_unknown(rows):
        try:
            resolve_unknown_session_input(
                db, epoch=epoch, admission_id=row['admission_id'], generation=row['generation'],
                _terminal_write=lambda conn, lost: close_discarded_turn(
                    db, conn, lost, AUTOMATION_INTERRUPTED_NOTICE))
        except RuntimeStoreError as exc:
            logger.warning('Lost automation admission %s left unknown: %s', row['admission_id'], exc.reason)
            continue
        release_admission_media(db, row['admission_id'])
        settled += 1
        logger.info('Lost automation admission %s on session %s settled interrupted (not replayed)',
                    row['admission_id'], row['target_session_id'])
    return settled


async def settle_recovered_session(authority, session_id, *, notice=None):
    """Settle only a turn fenced from an earlier owner of this session."""
    import asyncio

    from gateway.session_authorities import admission_owner
    from gateway.session_contract import SessionRef
    from hermes_state_runtime import RuntimeStoreError, list_session_admissions

    owner = await asyncio.to_thread(admission_owner, authority, session_id)
    if not owner:
        return None
    if owner not in authority.sessions:
        from gateway.session_route_recovery import restore_routed_session
        restore_routed_session(authority, owner)
        if owner not in authority.sessions:
            # The durable turn stays unknown until its native session can be mounted. Do not commit
            # a restart marker that has no live FIFO to own the resume.
            return None
    rows = await asyncio.to_thread(list_session_admissions, authority.db, session_id=owner)
    for row in rows:
        if (row['admission_id'] not in getattr(authority, 'restart_fenced_admissions', ())
                or row['status'] != 'unknown' or row['owner_epoch'] is None
                or row['owner_epoch'] >= authority.epoch or is_unattended(row)
                or heartbeat_session(row)):
            continue
        try:
            await authority.resolve_unknown_as_owner(
                SessionRef(authority.profile_id, owner), row['admission_id'], row['generation'],
                notice=notice, restart_resume=True)
        except RuntimeStoreError as exc:
            logger.warning('Lost admission %s left unknown: %s', row['admission_id'], exc.reason)
            continue
        authority.restart_fenced_admissions.discard(row['admission_id'])
        return row['admission_id']
    return None


async def settle_unattended_unknown(authority, ref) -> bool:
    """The drain found an ``unknown`` head (fenced in this owner, e.g. a lost managed worker):
    settle the unattended ones through the owner's resolution. True when any settled, so the
    drain re-reads its FIFO instead of pausing; a person's ``unknown`` row still pauses it."""
    import asyncio

    from agent.turn_failure_copy import AUTOMATION_INTERRUPTED_NOTICE
    from hermes_state_runtime import RuntimeStoreError, list_session_admissions
    rows = await asyncio.to_thread(list_session_admissions, authority.db, session_id=ref.session_id)
    settled = False
    for row in _unattended_unknown(rows):
        try:
            await authority.resolve_unknown_as_owner(
                ref, row['admission_id'], row['generation'], notice=AUTOMATION_INTERRUPTED_NOTICE)
        except RuntimeStoreError as exc:
            logger.warning('Lost automation admission %s left unknown: %s', row['admission_id'], exc.reason)
            continue
        settled = True
    return settled


async def warn_unattended_unknown(authority, ref) -> None:
    """Warn about remaining unknown admissions after restart recovery had its chance."""
    import asyncio

    import shlex
    from hermes_state_runtime import list_session_admissions

    rows = await asyncio.to_thread(list_session_admissions, authority.db, session_id=ref.session_id)
    runner = getattr(authority, 'runner', None)
    warned = getattr(authority, '_unknown_alerted', None)
    if warned is None:
        warned = authority._unknown_alerted = set()
    for row in rows:
        if row['status'] != 'unknown' or heartbeat_session(row):
            continue
        identity = (ref.session_id, row['admission_id'], row['generation'])
        if identity in warned:
            continue
        message = (f"Session {ref.session_id} has unknown admission {row['admission_id']}; "
                   f"resolve with: hermes sessions discard {shlex.quote(ref.session_id)} "
                   f"--admission {shlex.quote(row['admission_id'])}")
        logger.warning('%s', message)
        transports = list(getattr(runner, '_served_home_channel_transports', lambda: ())())
        delivered = bool(transports)
        for _profile, platform, _cfg, home, transport in transports:
            try:
                if not await runner._send_home_channel_message(
                        platform, home, transport, message, 'Unknown admission warning failed: %s'):
                    delivered = False
            except Exception:
                delivered = False
                logger.warning('Unknown admission warning failed', exc_info=True)
        if delivered:
            warned.add(identity)
