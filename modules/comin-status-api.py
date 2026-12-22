#!/usr/bin/env python3
"""Read-only JSON status API for comin and basic host health.

Listens only on the host's tailnet IPv4 address and exposes:
  GET /status  - comin status JSON plus host health details
  GET /health  - liveness probe
"""

import argparse
import datetime
import http.server
import json
import socket
import subprocess
import sys
from urllib.parse import urlsplit

ARGS = None


def run(argv, timeout=5):
    return subprocess.run(
        argv,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=timeout,
        check=False,
    )


def read_text(path):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return handle.read()
    except OSError:
        return ""


def collect_comin():
    try:
        proc = run([ARGS.comin, "status", "--json"], timeout=10)
    except (OSError, subprocess.SubprocessError) as exc:
        return None, f"comin status failed: {exc}"

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        return None, f"comin status exited {proc.returncode}: {detail}"

    try:
        return json.loads(proc.stdout), None
    except json.JSONDecodeError as exc:
        return None, f"invalid comin status JSON: {exc}"


def collect_uptime():
    try:
        return int(float(read_text("/proc/uptime").split()[0]))
    except (IndexError, ValueError):
        return None


def collect_load():
    try:
        return [float(part) for part in read_text("/proc/loadavg").split()[:3]]
    except ValueError:
        return []


def collect_memory():
    values = {}
    for line in read_text("/proc/meminfo").splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0].endswith(":"):
            try:
                values[parts[0][:-1]] = int(parts[1]) * 1024
            except ValueError:
                pass
    total = values.get("MemTotal", 0)
    available = values.get("MemAvailable", 0)
    return {"total": total, "available": available}


def collect_failed_units():
    try:
        proc = run(
            [
                ARGS.systemctl,
                "list-units",
                "--failed",
                "--no-legend",
                "--plain",
                "--no-pager",
            ],
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return []

    if proc.returncode != 0:
        return []

    units = []
    for raw_line in proc.stdout.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        fields = line.split(None, 4)
        unit = fields[0]
        description = fields[4] if len(fields) >= 5 else ""
        units.append({"unit": unit, "description": description})
    return units


def collect_journal_tail(lines=30):
    try:
        proc = run(
            [
                ARGS.journalctl,
                "-u",
                "comin",
                "-n",
                str(lines),
                "--no-pager",
                "-o",
                "cat",
            ],
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return []

    if proc.returncode != 0:
        return []

    return [line for line in proc.stdout.splitlines() if line.strip()][-lines:]


def collect_status():
    comin, comin_error = collect_comin()
    return {
        "hostname": socket.gethostname(),
        "collected_at": datetime.datetime.now(datetime.timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "comin": comin,
        "comin_error": comin_error,
        "uptime_seconds": collect_uptime(),
        "load": collect_load(),
        "memory": collect_memory(),
        "failed_units": collect_failed_units(),
        "journal_tail": collect_journal_tail(),
    }


class StatusHandler(http.server.BaseHTTPRequestHandler):
    server_version = "comin-status-api/1"

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/health":
            payload = {"ok": True}
        elif path == "/status":
            payload = collect_status()
        else:
            self.send_error(404, "Not found")
            return

        body = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass


class StatusServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def tailscale_ip():
    proc = run([ARGS.tailscale, "ip", "-4"], timeout=5)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(detail or "tailscale ip -4 failed")
    for line in proc.stdout.splitlines():
        ip = line.strip()
        if ip:
            return ip
    raise RuntimeError("tailscale has no IPv4 address")


def main():
    global ARGS

    parser = argparse.ArgumentParser()
    parser.add_argument("--comin", required=True)
    parser.add_argument("--journalctl", required=True)
    parser.add_argument("--systemctl", required=True)
    parser.add_argument("--tailscale", required=True)
    parser.add_argument("--port", type=int, default=8092)
    parser.add_argument("--host", default=None)
    ARGS = parser.parse_args()

    try:
        host = ARGS.host or tailscale_ip()
    except Exception as exc:  # noqa: BLE001 - startup failure should be logged and retried
        print(f"comin-status-api: cannot bind tailnet address: {exc}", file=sys.stderr)
        return 1

    server = StatusServer((host, ARGS.port), StatusHandler)
    print(
        f"comin-status-api: listening on http://{host}:{ARGS.port}",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
