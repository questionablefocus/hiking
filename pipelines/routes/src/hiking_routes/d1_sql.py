"""SQL literals for D1. Values are inlined, so statements need no bound parameters (D1 allows 100 per query)."""

import math


def storable_value(value):
    """SQLite TEXT can't hold a NUL inlined in a literal, so it's dropped before storing (and before comparing)."""
    return value.replace("\x00", "") if isinstance(value, str) else value


def sql_literal(value) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return str(int(value))
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"Can't store {value} in D1")
        return repr(value)
    if isinstance(value, str):
        return "'" + storable_value(value).replace("'", "''") + "'"
    raise TypeError(f"No SQL literal for {type(value).__name__}")
