from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

RUNNER = Path(__file__).resolve().parents[1] / "scripts" / "local-stack" / "run-jobs.mjs"

QUEUE = """
let refusals = Number(process.env.REFUSALS ?? 0)
const rows = [
  { jobId: 'left-over', holder: 'gone/0', status: 'claimed' },
  { jobId: 'waiting', holder: null, status: 'queued' },
  { jobId: 'broken', holder: null, status: 'dead' },
]
const from = async () => (refusals-- > 0 ? Promise.reject(new Error('starting up')) : rows)
export const getDb = () => ({ select: () => ({ from }) })
export const releaseJobs = async (held) => (console.log('released', held.map((job) => job.jobId).join()), held.length)
export const listJobsToDispatch = async () => (console.log('looked'), process.exit(0))
"""

APP = {
    "jobs-queue/repository.ts": QUEUE,
    "db/index.ts": "export { getDb } from '../jobs-queue/repository.ts'",
    "db/schema/bff-job-queue.ts": "export const bffJobQueue = {}",
    "db/tenant-context.ts": "export const withPlatformAccess = (_reason, work) => work()",
    "jobs-queue/task-run.ts": "export const runBffJobTask = async () => ({ outcome: 'done' })",
    "jobs-queue/task.ts": "export const priorityName = String, sliceTimeoutMs = () => 1000, staleSeconds = () => 360",
}


@pytest.mark.skipif(shutil.which("bun") is None, reason="bun is not installed")
@pytest.mark.parametrize("refusals", [0, 2])
def test_a_job_the_last_runner_never_gave_back_is_queued_again_before_the_first_look(tmp_path, refusals):
    for name, source in APP.items():
        file = tmp_path / "bff" / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(source)
    result = subprocess.run(
        ["bun", "run", str(RUNNER)],
        cwd=tmp_path,
        env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "REFUSALS": str(refusals)},
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    told = [line for line in result.stdout.splitlines() if line.startswith(("released", "looked"))]
    assert told == ["released left-over", "looked"], result.stderr
    assert result.stderr.count("trying again") == refusals
