import datetime
import json
import os
import sys


def load_local_env(env_path: str) -> None:
    if not os.path.exists(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


def pick_latest_value(metric_res: dict, candidate_keys: list[str]):
    if not isinstance(metric_res, dict) or metric_res.get("status") == "error":
        return None
    for container_key in ("days", "items", "records", "series", "nights"):
        arr = metric_res.get(container_key)
        if isinstance(arr, list) and arr:
            for item in reversed(arr):
                if not isinstance(item, dict):
                    continue
                for k in candidate_keys:
                    val = item.get(k)
                    if val is not None:
                        return val
    summary = metric_res.get("summary")
    if isinstance(summary, dict):
        for k in candidate_keys:
            if summary.get(k) is not None:
                return summary.get(k)
    return None


def main() -> None:
    load_local_env(os.path.join(os.getcwd(), ".env"))
    email = os.environ.get("ZEPP_EMAIL", "").strip()
    password = os.environ.get("ZEPP_PASSWORD", "").strip()
    if not email or not password or "example.com" in email or "your-password" in password:
        print(json.dumps({"ok": False, "configured": False, "error": "ZEPP_EMAIL / ZEPP_PASSWORD belum diisi."}))
        return

    try:
        from zepp_mcp.server import (
            zepp_daily_summary,
            zepp_health_metrics,
            zepp_sleep,
        )
    except Exception as exc:
        print(json.dumps({"ok": False, "configured": True, "error": f"Gagal import zepp_mcp: {exc}"}))
        return

    tz_wib = datetime.timezone(datetime.timedelta(hours=7))
    today = datetime.datetime.now(tz_wib).date()
    start = (today - datetime.timedelta(days=6)).isoformat()
    end = today.isoformat()

    try:
        sleep_res = zepp_sleep(from_date=start, to_date=end, enrich=True)
        if sleep_res.get("status") == "error":
            print(
                json.dumps(
                    {
                        "ok": False,
                        "configured": True,
                        "authError": "auth" in str(sleep_res.get("error", "")).lower()
                        or "login" in str(sleep_res.get("error", "")).lower()
                        or "password" in str(sleep_res.get("error", "")).lower(),
                        "error": str(sleep_res.get("error") or "Zepp sleep error"),
                    }
                )
            )
            return

        readiness_res = zepp_health_metrics(metric="readiness", from_date=start, to_date=end)
        hrv_res = zepp_health_metrics(metric="hrv", from_date=start, to_date=end)
        rhr_res = zepp_health_metrics(metric="resting_heart_rate", from_date=start, to_date=end)
        body_res = zepp_health_metrics(metric="body_charge", from_date=start, to_date=end)
        stress_res = zepp_health_metrics(metric="stress", from_date=start, to_date=end)
        daily_res = zepp_daily_summary(from_date=start, to_date=end)

        nights = sleep_res.get("nights") if isinstance(sleep_res, dict) else []
        if not isinstance(nights, list):
            nights = []
        latest_night = nights[-1] if nights else {}
        readiness_obj = latest_night.get("readiness") if isinstance(latest_night.get("readiness"), dict) else {}

        total_min = (
            latest_night.get("total_asleep_minutes")
            or latest_night.get("total_sleep_minutes")
            or latest_night.get("sleep_minutes")
            or latest_night.get("duration_minutes")
            or 0
        )
        sleep_hours = round(float(total_min) / 60.0, 2) if total_min else None

        readiness = (
            readiness_obj.get("readiness_score")
            or latest_night.get("readiness_score")
            or pick_latest_value(readiness_res, ["readiness_score", "score", "value"])
        )
        hrv_ms = (
            readiness_obj.get("sleep_hrv_rmssd_ms")
            or latest_night.get("overnight_hrv_rmssd_ms")
            or latest_night.get("hrv_rmssd_ms")
            or pick_latest_value(
                hrv_res,
                ["overnight_rmssd_ms", "sleep_hrv_rmssd_ms", "hrv_rmssd_ms", "rmssd_ms", "value"],
            )
        )
        resting_hr = (
            latest_night.get("resting_heart_rate_bpm")
            or pick_latest_value(rhr_res, ["resting_heart_rate_bpm", "resting_heart_rate", "rhr", "bpm", "value"])
        )
        body_charge = pick_latest_value(body_res, ["body_charge", "latest", "current", "max", "value"])
        stress_avg = pick_latest_value(stress_res, ["avg", "average", "stress_avg", "value"])
        spo2 = latest_night.get("overnight_spo2_avg") or latest_night.get("spo2_avg")

        steps = None
        daily_days = daily_res.get("days") if isinstance(daily_res, dict) else []
        if isinstance(daily_days, list) and daily_days:
            steps = daily_days[-1].get("steps")

        compact_nights = []
        for n in nights[-5:]:
            mins = (
                n.get("total_asleep_minutes")
                or n.get("total_sleep_minutes")
                or n.get("sleep_minutes")
                or n.get("duration_minutes")
                or 0
            )
            r_obj = n.get("readiness") if isinstance(n.get("readiness"), dict) else {}
            compact_nights.append(
                {
                    "date": n.get("date") or n.get("date_time"),
                    "sleepHours": round(float(mins) / 60.0, 2) if mins else None,
                    "sleepScore": n.get("sleep_score"),
                    "deepMin": n.get("deep_minutes") or n.get("deep_sleep_minutes"),
                    "remMin": n.get("rem_minutes") or n.get("rem_sleep_minutes"),
                    "restingHr": n.get("resting_heart_rate_bpm"),
                    "readiness": r_obj.get("readiness_score") or n.get("readiness_score"),
                    "hrvMs": r_obj.get("sleep_hrv_rmssd_ms") or n.get("overnight_hrv_rmssd_ms"),
                }
            )

        out = {
            "ok": True,
            "configured": True,
            "latest": {
                "date": latest_night.get("date") or latest_night.get("date_time") or end,
                "sleepHours": sleep_hours,
                "sleepScore": latest_night.get("sleep_score"),
                "deepMin": latest_night.get("deep_minutes") or latest_night.get("deep_sleep_minutes"),
                "remMin": latest_night.get("rem_minutes") or latest_night.get("rem_sleep_minutes"),
                "lightMin": latest_night.get("light_minutes") or latest_night.get("light_sleep_minutes"),
                "efficiency": latest_night.get("sleep_efficiency_percent") or latest_night.get("efficiency"),
                "readiness": readiness,
                "hrvMs": hrv_ms,
                "restingHr": resting_hr,
                "bodyCharge": body_charge,
                "stressAvg": stress_avg,
                "spo2": spo2,
                "steps": steps,
            },
            "recentNights": compact_nights,
            "fetchedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
        print(json.dumps(out, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "configured": True, "error": str(exc)}))


if __name__ == "__main__":
    main()
