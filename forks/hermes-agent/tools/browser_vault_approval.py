"""Private, one-use origin records for model-driven vault fills."""

from collections import OrderedDict
from contextlib import contextmanager
from threading import Lock

_lock = Lock()
_records = OrderedDict()
_NO_TAB = object()
_MAX_RECORDS = 1024


def _key(call_id, task_id):
    call_id = str(call_id or "").strip()
    return (call_id, str(task_id or "default")) if call_id else None


def record(call_id, task_id, origin, target="browser", handle=""):
    key = _key(call_id, task_id)
    if key is None:
        return
    with _lock:
        _records[key] = (origin or _NO_TAB, target, handle)
        _records.move_to_end(key)
        while len(_records) > _MAX_RECORDS:
            _records.popitem(last=False)


def _read(call_id, task_id, lookup):
    key = _key(call_id, task_id)
    if key is None:
        return None
    with _lock:
        value = lookup(key, None)
    return value if value and value[0] is not _NO_TAB else None


def take(call_id, task_id):
    return _read(call_id, task_id, _records.pop)


def peek(call_id, task_id):
    """``take`` without consuming, so an approval hook can check the origin the fill is bound to."""
    return _read(call_id, task_id, _records.get)


def discard(call_id, task_id):
    key = _key(call_id, task_id)
    if key is not None:
        with _lock:
            _records.pop(key, None)


@contextmanager
def discard_after(function_name, call_id, task_id):
    """Drop a vault call's record however the call ends, so a refusal or exception never leaves one."""
    try:
        yield
    finally:
        if function_name == "browser_vault":
            discard(call_id, task_id)
