# Debug a failed rollout in PostHog

The shipper reads a file from where it stands when the shipper starts, so a line
written while no shipper ran on that node (its first start, or a restart) is
not in PostHog. When the rows stop short of the crash, read the pod itself:
`kubectl logs -n <namespace> <pod> --previous` for the container that crashed,
without `--previous` for one still running.

## Recipe

Use the PostHog MCP's `query-logs` (or Logs in the PostHog UI with the same
filters). Always add `deployment.environment.name` (`dev` or `prod`).

1. **Which pod is stuck?** The Warning events of the window, newest first:

   ```json
   { "query": {
       "serviceNames": ["k8s-events"],
       "severityLevels": ["warn"],
       "filterGroup": [
         { "key": "deployment.environment.name", "type": "log_resource_attribute", "operator": "exact", "value": "dev" }
       ],
       "dateRange": { "date_from": "-1h" } } }
   ```

   Each row's body is the event's note; its attributes carry
   `k8s.event.reason`, `k8s.object.kind`, `k8s.object.name` and
   `k8s.object.field_path` (which container). To look for one cause, filter
   `{ "key": "k8s.event.reason", "type": "log_attribute", "operator": "exact", "value": "Unhealthy" }`
   (or `BackOff`, `FailedScheduling`, `FailedMount`, `Failed`).

2. **What did it say?** Everything for that pod, events and its own lines
   together, oldest first:

   ```json
   { "query": {
       "filterGroup": [
         { "key": "k8s.pod.name", "type": "log_resource_attribute", "operator": "exact", "value": "cms-7d9f8c6b5-x2x9q" },
         { "key": "deployment.environment.name", "type": "log_resource_attribute", "operator": "exact", "value": "dev" }
       ],
       "orderBy": "earliest",
       "dateRange": { "date_from": "-1h" } } }
   ```

   Not sure of the pod name? Take it from the events (`k8s.object.name`), or
   filter `k8s.pod.name` with `starts_with` and the workload's name.
   `k8s.deployment.name` is on most container lines, but not on a new pod's
   first lines when they come before the shipper has learned of the pod.
