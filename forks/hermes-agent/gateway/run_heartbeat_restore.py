"""Recover heartbeat watches from the gateway's canonical persisted routing index."""
from __future__ import annotations

import json
import logging

logger = logging.getLogger("gateway.run")


async def restore_heartbeat_watches(runner) -> None:
    """Retryable startup/poll scan; failed reads never prune existing watches.

    All storage reads and profile scope entries run in the executor.
    """
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    from gateway.run import _profile_runtime_scope, _multiplex_profile_homes
    from gateway.run_heartbeat_acceptance import NO_SESSION, note_heartbeat_skip
    from gateway.run_idle_gates import profile_has_active_heartbeat
    from hermes_cli.heartbeat import HeartbeatManager, HeartbeatState, _legacy_route, migrate_heartbeat_to_route
    from hermes_cli.goals import _get_session_db
    from hermes_constants import get_hermes_home, set_hermes_home_override, reset_hermes_home_override
=======
    from gateway.run import _profile_runtime_scope
    from gateway.run_idle_gates import profile_active_heartbeat_ids
    from hermes_cli.heartbeat import HeartbeatManager
    from hermes_constants import get_hermes_home
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5

    store = runner.session_store

    def scan():
        home = getattr(store, "_routing_home", None) or get_hermes_home()
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
        multiplex = bool(getattr(getattr(runner, "config", None), "multiplex_profiles", False))
        profile_homes = list(_multiplex_profile_homes(runner.config)) if multiplex else []
        watched_homes = [home, *(profile_home for _name, profile_home in profile_homes)]
        if not any(profile_has_active_heartbeat(path) for path in dict.fromkeys(watched_homes)):
            return []
        groups = {}
        unwatched = {}  # route -> why the scan cannot watch it; None for a watchable route
        token = set_hermes_home_override(str(home))
        try:
=======
        # Cheap gate: with no heartbeat persisted in any served profile there is nothing to
        # restore — skip the per-origin profile-scope re-parse over every routed session.
        per_home = [profile_active_heartbeat_ids(h) for h in _watched_homes(runner, home)]
        if not any(ids is None or ids for ids in per_home):
            return restored
        # Only routes whose session holds an active row anywhere need a profile resolve; the
        # resolved profile still confirms below. An unprovable store keeps the full sweep.
        wanted: set[str] | None = set()
        for ids in per_home:
            if ids is None:
                wanted = None
                break
            wanted.update(ids)
        with _profile_runtime_scope(home):
            # Enter each profile's scope once per scan, not once per routed session: a scope entry
            # hydrates the secret scope and terminal policy, so N sessions cost N parses otherwise.
            # Sources are read through _restored_source so the persisted receiving bot is re-pinned
            # before the scope key is derived; the same source object is what gets registered.
            by_scope: dict = {}
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
            for entry in store.list_sessions():
                if entry.origin is None or not entry.session_id or entry.suspended:
                    unwatched[entry.session_key] = (
                        "its session is suspended" if entry.suspended else
                        "its session has no saved origin" if entry.session_id else NO_SESSION)
                    continue
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
                unwatched[entry.session_key] = None
=======
                if wanted is not None and entry.session_id not in wanted:
                    continue
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
                try:
                    source = runner._restored_source(entry)
                    groups.setdefault(runner._profile_scope_key_for_source(source), []).append((entry, source))
                except Exception:
                    unwatched[entry.session_key] = "its saved origin could not be restored"
                    logger.debug("heartbeat restore for %s failed", entry.session_key, exc_info=True)
        except BaseException:
            reset_hermes_home_override(token)
            raise
        for _name, profile_home in profile_homes:
            groups.setdefault(profile_home, [])
        if not multiplex:
            groups.setdefault(None, [])
        warned = getattr(runner, "_heartbeat_unresolved_legacy", None)
        if warned is None:
            warned = runner._heartbeat_unresolved_legacy = set()
        restored = []
        for scope, group in groups.items():
            try:
                context = (runner._profile_scope_for_source(group[0][1]) if group else
                           _profile_runtime_scope(scope) if scope is not None else runner._standalone_launch_scope())
                with context:
                    db = _get_session_db()
                    if db is None:
                        continue
                    for meta_key, raw in db.list_meta_prefix("heartbeat:"):
                        if meta_key.startswith("heartbeat:route:"):
                            try:
                                state = HeartbeatState.from_json(raw)
                                route = meta_key[len('heartbeat:route:'):]
                                before = state.last_error
                                if state.schedule and state.next_fire_or_none() is None and state.last_error != before:
                                    HeartbeatManager('', route_key=route, db=db).record_error(state.last_error)
                                # The poller reports a route it already watches; two reporters would alternate.
                                elif (route not in (getattr(runner, "_heartbeat_watch", None) or {})
                                      and (reason := unwatched.get(route, NO_SESSION))):
                                    note_heartbeat_skip(runner, route, state, reason)
                            except (ValueError, TypeError, AttributeError):
                                pass
                            continue
                        session_id = meta_key[len("heartbeat:"):]
                        try:
                            data = json.loads(raw)
                            if not isinstance(data, dict) or data.get("status") not in {"active", "paused"}:
                                continue
                            state = HeartbeatState.from_json(raw)
                            if not state.prompt.strip():
                                continue
                            before = state.last_error
                            if not state.valid_cadence():
                                if state.last_error != before:
                                    current_raw = db.get_meta(meta_key)
                                    current = HeartbeatState.from_json(current_raw) if current_raw else None
                                    if current is not None and current.last_error != state.last_error:
                                        current.last_error = state.last_error
                                        db.set_meta(meta_key, current.to_json())
                                continue
                            route, archived = _legacy_route(session_id, db, store._routing_db, store._routing_scope())
                            if route and not archived:
                                migrate_heartbeat_to_route(session_id, route, db=db)
                                continue
                        except (ValueError, TypeError, AttributeError, RuntimeError):
                            pass
                        unresolved_key = (str(scope or home), session_id)
                        if unresolved_key not in warned:
                            warned.add(unresolved_key)
                            logger.warning("heartbeat legacy session %s has no resolvable route", session_id)
                    for entry, source in group:
                        try:
                            if (store.peek_session_id(entry.session_key) == entry.session_id and
                                    HeartbeatManager(entry.session_id, route_key=entry.session_key, db=db).is_active()):
                                restored.append((entry.session_key, source, entry.session_id))
                        except Exception:
                            logger.debug("heartbeat restore for %s failed", entry.session_key, exc_info=True)
            except Exception:
                logger.debug("heartbeat restore scope for %s failed", scope or home, exc_info=True)
        reset_hermes_home_override(token)
        return restored

    try:
        for key, source, session_id in await runner._run_in_executor_with_context(scan):
            runner._register_heartbeat_watch(key, source, session_id)
    except Exception:
        logger.debug("heartbeat restore scan failed; retrying on next poll", exc_info=True)
