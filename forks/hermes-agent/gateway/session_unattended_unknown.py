"""Keep unknown admissions paused until their owner or an operator resolves them."""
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
    """Compatibility hook for authority startup; unknown rows remain paused."""
    return 0


async def settle_recovered_session(authority, session_id, *, notice=None):
    """Compatibility hook for startup resume; never resolve an unknown row."""
    return None


async def settle_unattended_unknown(authority, ref) -> bool:
    """Warn about non-heartbeat unknown admissions without resolving them."""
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
    return False
