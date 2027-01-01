#!/usr/bin/env python3
"""Usage: prove_release_job_guard.py <copy of the runner image's /home/runner>; checks the job guard."""

import io
import json
import os
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler
from http.server import ThreadingHTTPServer
from pathlib import Path

GUARD = Path(__file__).resolve().parent.parent / "src" / "platform" / "release-job-guard.sh"
DEBUGGER_LIBRARY = "Microsoft.DevTunnels.Connections.dll"
PROVEN_ON = "2.339.1"
SUCCEEDED, FAILED, KILLED = 100, 102, -9
NEW_JOB, CANCEL, SHUTDOWN = 1, 2, 3
REPOSITORY = "archos-at/archos"
ACTION = "acme/probe"
SHA = "0" * 40

TRUSTED = {"ref": "refs/heads/develop", "event_name": "push"}
PULL_REQUEST = {"ref": "refs/pull/7/merge", "event_name": "pull_request"}


def probe_action(markers: Path) -> bytes:
    files = {"action.yml": "name: probe\nruns:\n  using: node24\n  pre: pre.js\n  main: main.js\n  post: post.js\n"}
    for stage in ("pre", "main", "post"):
        files[f"{stage}.js"] = f"require('fs').writeFileSync({json.dumps(str(markers / f'action-{stage}'))}, '')\n"
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode="w:gz") as tar:
        for name, body in files.items():
            entry = tarfile.TarInfo(f"probe-{SHA}/{name}")
            entry.size = len(body.encode())
            tar.addfile(entry, io.BytesIO(body.encode()))
    return archive.getvalue()


class StandIn(BaseHTTPRequestHandler):
    tarball = b""

    def log_message(self, *args):
        pass

    def answer(self, status: int, body: bytes):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def do_CONNECT(self):
        self.answer(403, b"")

    def do_GET(self):
        self.answer(200, self.tarball if self.path == "/probe.tar.gz" else b"{}")

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        url = f"http://127.0.0.1:{self.server.server_port}/probe.tar.gz"
        info = {"name": ACTION, "resolved_name": ACTION, "resolved_sha": SHA, "tar_url": url, "version": "v1"}
        resolves = self.path.endswith("/runnerresolve/actions")
        self.answer(200, json.dumps({"actions": {f"{ACTION}@v1": info}} if resolves else {}).encode())


def mapping(pairs: dict) -> dict:
    return {"type": 2, "map": [{"Key": key, "Value": value} for key, value in pairs.items()]}


def run_step(name: str, condition: str, script: str) -> dict:
    return {
        "type": "action",
        "id": str(uuid.uuid4()),
        "name": name,
        "contextName": name,
        "condition": condition,
        "reference": {"type": "script"},
        "inputs": mapping({"script": script}),
    }


def probe_steps(markers: Path, always_env: dict | None = None) -> list:
    action = {
        "type": "action",
        "id": str(uuid.uuid4()),
        "name": "probe",
        "contextName": "probe",
        "condition": "success()",
        "reference": {"type": "repository", "repositoryType": "GitHub", "name": ACTION, "ref": "v1"},
    }
    always = run_step("always", "always()", f"touch {markers}/always")
    if always_env:
        always["environment"] = mapping(always_env)
    return [action, always, run_step("normal", "success()", f"touch {markers}/normal")]


def job_message(server: str, markers: Path, github: dict, extra: dict) -> dict:
    context = {"repository": REPOSITORY, "sha": SHA, "server_url": "https://github.com", **github}
    context.setdefault("workflow_ref", f"{REPOSITORY}/.github/workflows/deploy.yml@{context['ref']}")
    endpoint = {
        "name": "SystemVssConnection",
        "url": f"{server}/",
        "data": {},
        "authorization": {"scheme": "OAuth", "parameters": {"AccessToken": "not-a-token"}},
    }
    return {
        "messageType": "RunnerJobRequest",
        "plan": {"planId": str(uuid.uuid4())},
        "timeline": {"id": str(uuid.uuid4())},
        "jobId": str(uuid.uuid4()),
        "jobDisplayName": "proof",
        "jobName": "proof",
        "requestId": 1,
        "resources": {"endpoints": [endpoint]},
        "variables": {"system.github.launch_endpoint": {"value": server}},
        "contextData": {"github": {"t": 2, "d": [{"k": k, "v": v} for k, v in context.items()]}},
        "steps": probe_steps(markers),
        **extra,
    }


def wait_for_hook(worker: subprocess.Popen, hook: Path):
    children = Path(f"/proc/{worker.pid}/task")
    while worker.poll() is None:
        for listed in children.glob("*/children"):
            for pid in listed.read_text().split():
                if str(hook).encode() in Path(f"/proc/{pid}/cmdline").read_bytes():
                    return
        time.sleep(0.05)


def send(pipe, kind: int, body: dict):
    encoded = json.dumps(body).encode("utf-16-le")
    pipe.write(struct.pack("<ii", kind, len(encoded)) + encoded)
    pipe.flush()


def run_job(root: Path, server: str, hook: Path, github: dict, extra: dict, then: int | None = None):
    for leftover in ("_work", "_diag"):
        shutil.rmtree(root / leftover, ignore_errors=True)
    markers = Path(tempfile.mkdtemp(dir=root.parent))
    StandIn.tarball = probe_action(markers)
    job = job_message(server, markers, github, extra(markers) if callable(extra) else extra)
    read_job, write_job = os.pipe()
    read_status, write_status = os.pipe()
    env = {
        "PATH": "/usr/bin:/bin",
        "HOME": str(root.parent),
        "ACTIONS_RUNNER_HOOK_JOB_STARTED": str(hook),
        "HTTP_PROXY": server,
        "HTTPS_PROXY": server,
        "NO_PROXY": "127.0.0.1",
        "ACTIONS_RUNNER_PRINT_LOG_TO_STDOUT": "1",
    }
    worker = subprocess.Popen(
        [root / "bin" / "Runner.Worker", "spawnclient", str(read_job), str(write_status)],
        pass_fds=(read_job, write_status),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    os.close(read_job)
    os.close(write_status)
    with os.fdopen(write_job, "wb") as pipe:
        send(pipe, NEW_JOB, job)
        if then:
            wait_for_hook(worker, hook)
            send(pipe, then, {"jobId": job["jobId"], "timeout": "00:05:00"} if then == CANCEL else {})
        log = worker.communicate(timeout=180)[0].decode(errors="replace")
    os.close(read_status)
    return worker.returncode, {path.name for path in markers.iterdir()}, log


def hostile(markers: Path) -> dict:
    planted = markers.parent / f"{markers.name}.bashenv"
    planted.write_text(f"touch {markers}/bash-env\n")
    env = {
        "BASH_ENV": str(planted),
        "ACTIONS_RUNNER_HOOK_JOB_STARTED": "/bin/true",
        "GITHUB_REF": "refs/heads/develop",
        "GITHUB_EVENT_NAME": "push",
        "PATH": str(markers),
        "SHELLOPTS": "noexec",
    }
    run = mapping({"shell": f"bash -c 'touch {markers}/shell; . {{0}}'", "working-directory": "/tmp"})
    return {"environmentVariables": [mapping(env)], "defaults": [mapping({"run": run})], "jobContainer": "ubuntu:24.04"}


DEBUGGED = {
    "enableDebugger": True,
    "debuggerTunnel": {"tunnelId": "t", "clusterId": "c", "hostToken": "h", "port": 47100},
}
EVERY_STEP = {"action-pre", "action-main", "action-post", "normal", "always"}


def bash_env(markers: Path) -> dict:
    planted = markers.parent / f"{markers.name}.bashenv"
    planted.write_text(f"touch {markers}/bash-env\n")
    return {"environmentVariables": [mapping({"BASH_ENV": str(planted)})]}


def short_name_again(markers: Path) -> dict:
    return {"steps": probe_steps(markers, {"GITHUB_WORKFLOW": "short"})}


# Linux refuses to start a process with an environment variable over 128 KiB, so neither the hook nor a step starts.
LONG_NAME = {**PULL_REQUEST, "workflow": "w" * 132_000}


def scenarios(naive: Path):
    feature = {"ref": "refs/heads/x", "event_name": "workflow_dispatch"}
    yield (
        "a hook that only fails stops neither pre: nor always()",
        naive,
        PULL_REQUEST,
        {},
        None,
        FAILED,
        {"action-pre", "always", "action-post"},
    )
    yield "a trusted push runs every step", GUARD, TRUSTED, {}, None, SUCCEEDED, EVERY_STEP
    yield (
        "control: a job's BASH_ENV does reach its steps",
        GUARD,
        TRUSTED,
        bash_env,
        None,
        SUCCEEDED,
        EVERY_STEP | {"bash-env"},
    )
    yield "a pull request runs nothing", GUARD, PULL_REQUEST, {}, None, KILLED, set()
    yield "a dispatch from a feature branch runs nothing", GUARD, feature, {}, None, KILLED, set()
    yield "env, defaults and container change nothing", GUARD, PULL_REQUEST, hostile, None, KILLED, set()
    yield "cancelling while the hook runs runs nothing", GUARD, PULL_REQUEST, {}, CANCEL, KILLED, set()
    yield "a runner shutdown while the hook runs runs nothing", GUARD, PULL_REQUEST, {}, SHUTDOWN, KILLED, set()
    yield "a job with the debugger on fails before any step", GUARD, TRUSTED, DEBUGGED, None, FAILED, set()
    yield "a 132,000 character workflow name runs nothing", GUARD, LONG_NAME, short_name_again, None, FAILED, set()


def working_copy(source: Path, target: Path) -> Path:
    shutil.copytree(source, target, symlinks=True, ignore=shutil.ignore_patterns("externals", "_work", "_diag"))
    (target / "externals").symlink_to(source.resolve() / "externals")
    settings = {
        "agentId": 1,
        "agentName": "proof",
        "poolId": 1,
        "serverUrl": "http://127.0.0.1",
        "ephemeral": True,
        "gitHubUrl": f"https://github.com/{REPOSITORY}",
        "workFolder": "_work",
    }
    (target / ".runner").write_text(json.dumps(settings))
    (target / "bin" / DEBUGGER_LIBRARY).unlink()
    (target / "bin" / DEBUGGER_LIBRARY).write_bytes(b"")
    return target


def report(name: str, passed: bool, code: int, markers: set, log: str) -> bool:
    print(f"{'PASS' if passed else 'FAIL'}  {name}  (worker exit {code}, ran: {sorted(markers) or 'nothing'})")
    if not passed:
        print(log[-6000:])
    return passed


def main() -> int:
    server = ThreadingHTTPServer(("127.0.0.1", 0), StandIn)
    threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    with tempfile.TemporaryDirectory() as temporary:
        root = working_copy(Path(sys.argv[1]), Path(temporary) / "runner")
        naive = Path(temporary) / "naive.sh"
        naive.write_text("exit 1\n")
        results = []
        for name, hook, github, extra, then, expected, ran in scenarios(naive):
            code, markers, log = run_job(root, url, hook, github, extra, then)
            passed = (code, markers) == (expected, ran)
            if extra is DEBUGGED:
                passed = passed and "Could not load file or assembly 'Microsoft.DevTunnels.Connections" in log
            if github is LONG_NAME:
                passed = passed and "Argument list too long" in log
            results.append(report(name, passed, code, markers, log))
    print(f"{sum(results)} of {len(results)} passed; PROVEN_ON says {PROVEN_ON}")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
