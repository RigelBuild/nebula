"""Accounting at completion of an exact heartbeat admission attempt.

Execution means entering the gateway's agent runner after turn preparation,
not reserving an adapter slot, successful model completion, or outbound delivery.
The done callback retains the watch's profile ContextVars and manager claim.
"""
import logging


logger = logging.getLogger("gateway.run")

SESSION_BUSY = "the session is busy with another turn"
NO_SESSION = "no current session for this route"
TURN_NOT_STARTED = "the turn ended before the agent started"
OWNER_CHANGED = "its session was replaced or suspended"


def note_heartbeat_skip(runner, route, state, reason):
    """Log why a due heartbeat did not fire, once per route until the reason changes or it fires.

    Log only: this runs on the event loop, where a store write can wait on the write lock. The restore
    scan calls it from an executor thread, so the shared dict sees only single get/set/pop operations.
    """
    from agent.estop import is_engaged
    if state is None or not state.is_due() or is_engaged():
        return
    reasons = vars(runner).setdefault("_heartbeat_skip_reasons", {})
    if reasons.get(route) != reason:
        reasons[route] = reason
        logger.warning("Heartbeat route %s did not fire: %s", route, reason)


def note_heartbeat_fired(runner, route):
    vars(runner).setdefault("_heartbeat_skip_reasons", {}).pop(route, None)


async def resolve_heartbeat_owner(runner, event, entry):
    """Keep normal reset/topic resolution, then admit only the original lineage."""
    expected = getattr(event, "_heartbeat_session_id", None)
    if not expected:
        return True
    resolved = entry.session_id
    if resolved != expected:
        def compression_tip():
            from persistence.core.errors import StoreUnavailable
            if (store := runner.session_store._persistence_for_key(entry.session_key)) is None:
                raise StoreUnavailable(f"no storage handle for {entry.session_key}")
            return store.lineage.tip(expected)

        tip = await runner._run_in_executor_with_context(compression_tip)
        if tip != resolved:
            logger.warning("Heartbeat route %s did not fire: %s", entry.session_key, OWNER_CHANGED)
            return False

    def paused():  # since it was queued: by its user, or because the chat no longer fits its model
        from hermes_cli.heartbeat import load_heartbeat
        state = load_heartbeat(resolved)
        return state is not None and state.status == "paused"

    from gateway.run_loop_acceptance import LOOP_TICK_METADATA, loop_tick_id
    # A quiet /loop run is marked like a heartbeat but answers to its own claim (an empty one for a slash command).
    is_loop_run = loop_tick_id(event) is not None or LOOP_TICK_METADATA in (getattr(event, "metadata", None) or {})
    if not is_loop_run and await runner._run_in_executor_with_context(paused):
        return False
    # Keep a value, not the mutable routing entry: preparation and hooks can yield
    # to /new or /stop before the agent runner starts.
    event._heartbeat_resolved_session_id = resolved
    return heartbeat_owner_is_current(runner, event, entry.session_key)


def heartbeat_owner_is_current(runner, event, session_key):
    expected = getattr(event, "_heartbeat_resolved_session_id", None)
    if not expected:
        return True
    current = runner.session_store.lookup_by_session_key(session_key)
    if current is not None and not current.suspended and current.session_id == expected:
        return True
    logger.warning("Heartbeat route %s did not fire: %s", session_key, OWNER_CHANGED)
    return False


def settle_heartbeat_attempt(event, manager, task=None):
    if not getattr(event, "_heartbeat_execution_started", False):
        try:
            manager.abandon_fire()
        except Exception:
            logger.warning("Failed to refund unexecuted heartbeat", exc_info=True)
    if task is not None and not task.cancelled():
        error = task.exception()
        if error is not None:
            manager.record_error(str(error))
        elif getattr(event, "_heartbeat_execution_started", False):
            manager.record_error("")


async def heartbeat_route_deliverable(runner, adapter, source, entry, *, check_envelope=True):
    """Whether a heartbeat can use this local, legacy, or committed messaging route.

    The poller uses the cheap adapter/local/legacy checks on every cycle; admission provenance
    is checked only for a slash command or when a due tick is actually admitted.
    """
    from gateway.session_local import LocalSessionAdapter

    if adapter is None:
        return False
    local = isinstance(adapter, LocalSessionAdapter)
    if not (getattr(adapter, "_message_handler", None) or local):
        return False
    if local or getattr(runner, "session_authority", None) is None or not check_envelope:
        return True
    from gateway.session_authorities import active_authority
    from gateway.session_automation import validated_committed_route_envelope

    authority = active_authority(runner)
    if authority is None or entry is None:
        return False

    await runner._run_in_executor_with_context(
        validated_committed_route_envelope, authority, adapter, source, entry
    )
    return True


def settle_busy_heartbeat(turn):
    """Refund a heartbeat steer the running agent never consumed."""
    claim, turn.heartbeat_claim = turn.heartbeat_claim, None
    if claim is None:
        return
    try:
        agent, ticket, manager = claim
        withdraw = getattr(agent, "withdraw_steer", None)
        if callable(withdraw) and withdraw(ticket):
            if manager.abandon_fire():
                logger.warning("Heartbeat route %s did not fire: the running turn ended before it read the heartbeat",
                               manager.route_key)
    except Exception:
        logger.warning("Failed to settle heartbeat steer", exc_info=True)


def steer_busy_heartbeat(runner, source, session_id, route) -> bool:
    """Claim a due steer only when this route has a running agent. False when that turn did not take it."""
    from agent.estop import check_paused
    from gateway.run import _AGENT_PENDING_SENTINEL
    from hermes_cli.heartbeat import HeartbeatManager

    state = runner._peek_session_state(route)
    agent = state.turn.agent if state else None
    if agent is None or agent is _AGENT_PENDING_SENTINEL or state.turn.heartbeat_steered:
        return False
    store = getattr(runner, "session_store", None)
    db = store._db_for_key(route) if store is not None else None
    manager = HeartbeatManager(session_id, route_key=route, db=db)
    if not manager.has_heartbeat() or manager.state.delivery_mode != "steer":
        return False
    if check_paused("heartbeat", logger):
        return False
    prompt = manager.due_prompt()
    if not prompt:
        return False
    event = runner._synthetic_prompt_event(source, prompt)
    event._heartbeat_session_id = session_id
    event.metadata["gateway_session_key"] = route
    ticket = ("heartbeat", session_id, manager.state.fire_count)
    try:
        accepted = bool(agent.steer(runner._steer_text_with_origin(prompt, event), ticket=ticket))
    except Exception as exc:
        logger.warning("Heartbeat steer failed for session %s", route, exc_info=True)
        manager.record_error(str(exc))
        manager.abandon_fire()
        return True  # already logged above
    if accepted:
        state.turn.heartbeat_steered = True
        state.turn.heartbeat_claim = (agent, ticket, manager)
        note_heartbeat_fired(runner, route)
    else:
        manager.abandon_fire()
    return accepted


async def recover_stalled_heartbeat(runner, authority, session_id, route, state, rows):
    """Recover only an observed heartbeat fence, retaining history and undelivered notices."""
    import json
    import time
    from gateway.session_contract import SessionRef
    from gateway.session_unattended_unknown import heartbeat_session, is_unattended
    from hermes_cli.heartbeat import POLL_SECONDS
    from hermes_state_runtime import get_session_admission
    from hermes_state_terminal import RESULT_PREFIX

    now = time.time()
    if authority is None:
        return
    key = 'heartbeat:recovery:' + route
    try:
        recovery = json.loads(authority.db.get_meta(key) or '{}')
        observation = recovery.get('observation')
        if observation and observation.get('attempted'):
            admission, generation = observation['identity']
            terminal = get_session_admission(authority.db, admission_id=admission)
            proven = (terminal is not None and terminal['generation'] == generation
                      and terminal['target_session_id'] == authority.logical_owner(session_id)
                      and terminal['status'] == 'terminal'
                      and (terminal['outcome'] == 'interrupted'
                           or authority.db.get_meta(RESULT_PREFIX + admission) is not None))
            if proven:
                recovered_at = observation.get('attempted_at', observation['since'])
                repeated = ('last_recovery' in recovery
                            and recovered_at - recovery['last_recovery'] < 3600)
                message = (f"Heartbeat {'repeat stall' if repeated else 'recovered'}: session {session_id}, "
                           f"admission {admission}, generation {generation}, "
                           f"unknown age {recovered_at - observation['since']:.0f}s")
                recovery['last_recovery'] = recovered_at
                recovery.setdefault('notices', []).append(message)
                recovery.pop('observation')
                authority.db.set_meta(key, json.dumps(recovery))
                logger.warning('%s', message)
        notices = recovery.get('notices', [])
        transports = list(getattr(runner, '_served_home_channel_transports', lambda: ())())
        for message in notices[:]:
            delivered = bool(transports)
            for _profile, platform, _cfg, home, transport in transports:
                try:
                    if not await runner._send_home_channel_message(
                            platform, home, transport, message, 'Heartbeat recovery notice failed: %s'):
                        delivered = False
                except Exception:
                    delivered = False
                    logger.warning('Heartbeat recovery notice failed', exc_info=True)
            if delivered:
                notices.remove(message)
                authority.db.set_meta(key, json.dumps(recovery))
        if not state or state.status != 'active' or state.schedule or state.interval_seconds <= 0:
            return
        observation = recovery.get('observation')
        if observation and observation.get('attempted'):
            return
        row = next((row for row in rows if row['status'] == 'unknown' and is_unattended(row)
                    and row.get('target_session_id') == authority.logical_owner(session_id)
                    and heartbeat_session(row)), None)
        if row is None:
            if recovery.pop('observation', None) is not None:
                authority.db.set_meta(key, json.dumps(recovery))
            return
        identity = [row['admission_id'], row['generation']]
        if observation is None or observation['identity'] != identity:
            recovery['observation'] = {'identity': identity, 'since': now, 'attempted': False}
            authority.db.set_meta(key, json.dumps(recovery))
            return
        if now - observation['since'] <= state.interval_seconds + POLL_SECONDS:
            return
        observation['attempted'] = True
        observation['attempted_at'] = now
        authority.db.set_meta(key, json.dumps(recovery))
    except Exception:
        logger.warning('Heartbeat recovery state unavailable for %s; FIFO remains paused', route, exc_info=True)
        return
    try:
        await authority.resolve_unknown_as_owner(
            SessionRef(authority.profile_id, authority.logical_owner(session_id)), *identity)
    except Exception:
        logger.warning('Heartbeat recovery failed for %s admission %s generation %s; FIFO remains paused',
                       session_id, *identity, exc_info=True)
        return
    # Reconcile from the durable row, just as a fresh runner does after a crash.
    await recover_stalled_heartbeat(runner, authority, session_id, route, state, [])


def _route_has_no_committed_input(authority, source, route):
    """A messaging route whose chat has committed no human input yet (only slash commands, which
    are not admissions): an automation admission has no provenance to borrow there and is refused
    ``not_found``. A LOCAL or detached route needs none (it rides ``local_automation_v1``)."""
    from gateway.config import Platform
    from gateway.session_automation import wake_route_envelope
    from gateway.session_detached import detached_route_of, route_entry
    if source.platform == Platform.LOCAL or detached_route_of(source):
        return False
    entry = route_entry(authority, route)
    return entry is not None and wake_route_envelope(authority, entry) is None


async def admit_heartbeat(runner, adapter, source, session_id, route) -> bool:
    """Coalesce overdue ticks behind the canonical FIFO, not an adapter-local slot.

    ``False`` only when the route holds no committed human input yet
    (``_route_has_no_committed_input``): the authority cannot take the tick and the caller runs the
    tick through the adapter, as ``admit_route_wake``'s callers do for a /loop tick; that turn's
    admission commits the provenance every later tick borrows."""
    import json
    from gateway.platforms.event import MessageEvent
    from hermes_cli.heartbeat import HeartbeatManager
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    from gateway.session_unattended_unknown import heartbeat_session
    from hermes_state_runtime import list_session_admissions
=======
    from persistence.core.errors import StoreUnavailable
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5

    from gateway.session_authorities import active_authority
    from gateway.session_persistence import authority_persistence
    authority = active_authority(runner)
    store = getattr(runner, 'session_store', None)
    db_for_key = getattr(store, '_db_for_key', None)
    manager = (HeartbeatManager(session_id, route_key=route, db=db_for_key(route))
               if callable(db_for_key) else HeartbeatManager(session_id))
    if authority is None:
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
        note_heartbeat_skip(runner, route, manager.state, "no active session authority for this profile")
        return
    if manager.state and manager.state.delivery_mode == "steer" and runner._is_session_running(route):
        from gateway.run import _AGENT_PENDING_SENTINEL
        turn = runner._peek_session_state(route).turn
        if turn.agent is _AGENT_PENDING_SENTINEL or turn.heartbeat_steered:
            note_heartbeat_skip(runner, route, manager.state, SESSION_BUSY)
            return
        authority._require_admission_open()
        if not manager.state.is_due():
            return
        from gateway.session_automation import snapshot_automation
        event = MessageEvent(text=manager.state.render_prompt(), source=source, internal=True,
            metadata={'gateway_session_key': route, 'gateway_session_id': session_id})
        await runner._run_in_executor_with_context(snapshot_automation, authority, adapter, event, 'heartbeat-validation')
        authority._require_admission_open()
        if runner.session_store.peek_session_id(route) != session_id or not runner._is_session_running(route):
            note_heartbeat_skip(runner, route, manager.state, "the session changed before the heartbeat was delivered")
        elif not steer_busy_heartbeat(runner, source, session_id, route):
            note_heartbeat_skip(runner, route, manager.state, SESSION_BUSY)
        return
    # Admissions live on the route's logical owner (the compression root), not its transcript tip;
    # a LOCAL route's heartbeat rides local_automation_v1.
    pending = list_session_admissions(authority.db, session_id=authority.logical_owner(session_id))
    await recover_stalled_heartbeat(runner, authority, session_id, route, manager.state, pending)
    earlier = [row for row in pending if heartbeat_session(row)]
    if earlier:
        note_heartbeat_skip(runner, route, manager.state,
                            "an earlier heartbeat has an unknown result" if any(r['status'] == 'unknown' for r in earlier)
                            else "an earlier heartbeat is still queued or running")
        return
=======
        return True  # a profile this runtime no longer serves: nobody runs the tick
    if (store := authority_persistence(authority)) is None:
        raise StoreUnavailable(f"no storage handle for {authority.profile_id}")
    # Admissions live on the route's logical owner (the compression root), not its transcript tip;
    # a LOCAL route's heartbeat rides local_automation_v1.
    pending = store.admissions.list(session_id=authority.logical_owner(session_id))
    if any(row.payload.get('native_text_v1', {}).get('automation', {}).get('heartbeat')
           or row.payload.get('local_automation_v1', {}).get('heartbeat') for row in pending):
        return True
    manager = HeartbeatManager(session_id)
    state = manager.state
    if state is None or not state.is_due():
        return True
    if _route_has_no_committed_input(authority, source, route):
        return False
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
    prompt = manager.due_prompt()
    if prompt is None:
        return True
    state = manager.state
    identity = json.dumps(['heartbeat', session_id, state.created_at, state.fire_count], separators=(',', ':'))
    event = MessageEvent(text=prompt, source=source, internal=True, message_id=identity,
        metadata={'gateway_session_key': route, 'gateway_session_id': session_id})
    event._heartbeat_session_id = session_id
    try:
        await authority.admit_automation(adapter, event, identity)
    except BaseException as exc:
        if isinstance(exc, Exception):
            manager.record_error(str(exc))
        # Readiness is not a delivery attempt, and cancellation before commit is not ACK.
        if getattr(event, '_gateway_accepted', False) is not True:
            manager.abandon_fire()
        raise
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    note_heartbeat_fired(runner, route)
=======
    return True
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
