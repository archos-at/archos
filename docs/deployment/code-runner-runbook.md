# Code runner runbook

## 1. The image exists, and the cluster may pull it

1. Merge the code to `develop` with the flag still off. CI's push run builds `code-runner` and, once
   every check passed, tags it `sha-<commit>` like the other images. The first push creates the GHCR
   package `ghcr.io/archos-at/code-runner`.
2. Open the package's settings (GitHub → archos-at → Packages → `code-runner` → Package settings):
   - **Manage Actions access** lists `archos-at/archos` with **Write**. A package first pushed by
     this repository's workflow gets that by itself. If the image job failed with
     `permission_denied: write_package` or `denied`, the package exists without the repository: add it
     here with Write and re-run the failed job.
   - **Inherit access from source repository** is on, and the visibility is private like the other
     images. The kubelet pulls with the stack's `registryUsername` / `registryPassword` (the
     registry pull Secret); that account must be able to read this package as it reads the others.
3. Check the tag exists, with any token that can read the org's packages:
   `docker manifest inspect ghcr.io/archos-at/code-runner:sha-<commit>`.

## 2. Turn it on for a stack

1. A PR to `develop` adding the same line to `deploy/pulumi/Pulumi.prod.yaml`, beside the other
   `*Enabled` switches, in exactly this form (the prod deploy and **Promote to prod** read it with
   `sed`):

   ```yaml
     grid-oib:codeRunnerEnabled: "true"
   ```

   Prod keeps the default replicas, 2 to 10.
2. Run **Promote to prod** for a commit that carries the line. Its check, and the prod deploy's,
   verifies GHCR has `code-runner:sha-<commit>` whenever the line says `true`.
3. Merge the promotion PR; the prod deploy waits for the `production` reviewers. Then
   [check it](#3-check-it-works) on prod.

## 3. Check it works

1. **Pods.** `kubectl -n grid get deploy code-runner`: ready `1/1` or more, pods `Running`.
   `kubectl -n grid get scaledobject code-runner`: `READY True`.
2. **Health**, from a chat pod (the NetworkPolicy admits only the chat tier, `agent-worker` and the frontend; `chat`
   is a StatefulSet, so `chat-0` exists):

   ```bash
   kubectl -n grid exec chat-0 -- python -c "import urllib.request; print(urllib.request.urlopen('http://code-runner:8080/health').read())"
   ```

   answers `b'ok'`, which means at least half the pod's slots are ready.
3. **A run**, from the same pod, without the agent:

   ```bash
   kubectl -n grid exec chat-0 -- python -c "import json, urllib.request as u; r = u.Request('http://code-runner:8080/run', json.dumps({'source': 'export default () => 6 * 7'}).encode(), {'content-type': 'application/json'}); print(u.urlopen(r).read())"
   ```

   answers `{"status":"ok","value":42,…}`.
4. **Logs.** `kubectl -n grid logs deploy/code-runner` shows `code runner listening` and no
   `slot exited while idle` or `slot restart failed` lines.
5. **From the app.** In a project chat, ask "Erstelle eine Excel-Tabelle mit drei Räumen und ihrer
   Summe und leg sie ins Projekt". Expect the file card for a `….xlsx`, then a filed draft that opens in
   the viewer. In Langfuse the turn's `chat-turn` trace carries the tag `feature:execute`, an
   `execute.run` step with `status: ok`, and the `execute-status` and `execute-files-made` scores.
6. **For a day.** `execute-status` scores of `unavailable` (their comment names `unreachable`, `busy`
   or `http_error`), runner pod restarts or OOM kills, and replicas sitting at the maximum. Alerts on
   these are not built yet.

## Turning it off

- **At once, without a deploy:** pause the runner at zero replicas,
  `kubectl -n grid annotate scaledobject code-runner autoscaling.keda.sh/paused-replicas="0"`. KEDA
  scales the Deployment to zero and keeps it there; the tool answers "the code runner could not be
  reached" and the agent answers without files. Undo with
  `kubectl -n grid annotate scaledobject code-runner autoscaling.keda.sh/paused-replicas-`. Follow up
  with the stack change above, or the next deploy is still on.

## The browser (Puppeteer in a run)

**Off at once:** `kubectl -n grid annotate scaledobject browser-renderer autoscaling.keda.sh/paused-replicas="0"`;
runs that launch a browser then fail and the agent falls back to Typst. Undo with
`autoscaling.keda.sh/paused-replicas-`, and follow up with the stack change.
