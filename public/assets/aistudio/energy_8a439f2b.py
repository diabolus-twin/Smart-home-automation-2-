"""Integrate cumulative meter deltas, splitting intervals at local midnight."""
from datetime import datetime, timedelta, time
from zoneinfo import ZoneInfo

def summarize(rows, start, end, timezone, period, tariff):
    zone = ZoneInfo(timezone)
    buckets = {}
    cursor = start
    while cursor < end:
        key = cursor.isoformat() if period == "daily" else cursor.strftime("%Y-%m")
        buckets.setdefault(key, {"period": key, "energy_kwh": 0.0, "coverage_seconds": 0.0})
        cursor += timedelta(days=1)
    lower = datetime.combine(start, time.min, zone).timestamp()
    upper = datetime.combine(end, time.min, zone).timestamp()
    resets = 0
    source_changes = 0
    for previous, current in zip(rows, rows[1:]):
        a, b = previous["measured"], current["measured"]
        if b <= lower or a >= upper or b <= a:
            continue
        if "data_source" in previous.keys() and "data_source" in current.keys() and previous["data_source"] != current["data_source"]:
            source_changes += 1
            continue
        delta = current["energy_kwh"] - previous["energy_kwh"]
        if delta < 0:
            resets += 1
            continue  # Reset boundary is unknown consumption; never invent a negative bill.
        left, right = max(a, lower), min(b, upper)
        while left < right:
            local = datetime.fromtimestamp(left, zone)
            midnight = datetime.combine(local.date() + timedelta(days=1), time.min, zone).timestamp()
            stop = min(right, midnight)
            key = local.date().isoformat() if period == "daily" else local.strftime("%Y-%m")
            buckets[key]["energy_kwh"] += delta * (stop-left)/(b-a)
            buckets[key]["coverage_seconds"] += stop-left
            left = stop
    for bucket in buckets.values():
        bucket["estimated_cost"] = round(bucket["energy_kwh"] * tariff, 4)
        bucket["energy_kwh"] = round(bucket["energy_kwh"], 6)
        bucket["coverage_seconds"] = round(bucket["coverage_seconds"], 2)
        bucket["has_data"] = bucket["coverage_seconds"] > 0
    return {"buckets": list(buckets.values()), "meter_reset_intervals_excluded": resets,
            "source_change_intervals_excluded": source_changes,
            "total_energy_kwh": round(sum(x["energy_kwh"] for x in buckets.values()), 6)}
