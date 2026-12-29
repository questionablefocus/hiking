"""SQL literals for D1. Values are inlined, so statements need no bound parameters (D1 allows 100 per query)."""

import math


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
        if "\x00" in value:
            raise ValueError(f"Can't store a NUL character in D1: {value!r}")
        return "'" + value.replace("'", "''") + "'"
    raise TypeError(f"No SQL literal for {type(value).__name__}")
