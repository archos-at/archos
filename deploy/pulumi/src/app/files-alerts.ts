import { FILES_ADDRESS } from "./files-address";

export const FILES_ALERT_RULES = "files-alert-rules";

export const FILES_ALERT_THRESHOLDS = {
  oldestQueuedMinutes: 30,
  queueStaleForMinutes: 15,
  failedShare: 0.2,
  failedShareWindow: "1h",
  failingForMinutes: 30,
} as const;

interface Rule {
  alert: string;
  expr: string;
  for: string;
  severity: "critical" | "warning";
  summary: string;
  check: string;
}

function rules(namespace: string): Rule[] {
  const t = FILES_ALERT_THRESHOLDS;
  const logs = `kubectl -n ${namespace} logs deploy/${FILES_ADDRESS.name} --since=1h`;
  const settled = (outcome: string) =>
    `sum(rate(files_read_seconds_count{${outcome}}[${t.failedShareWindow}]))`;
  return [
    {
      alert: "FilesQueueStale",
      expr: `max(files_queue_oldest_seconds) > ${t.oldestQueuedMinutes * 60}`,
      for: `${t.queueStaleForMinutes}m`,
      severity: "critical",
      summary: `A document has waited more than ${t.oldestQueuedMinutes} minutes to be read: the file service claims no work, or not enough`,
      check: `${logs} && kubectl -n ${namespace} get pods -l app.kubernetes.io/name=${FILES_ADDRESS.name}`,
    },
    {
      alert: "FilesReadsFailing",
      expr: `${settled('outcome="failed"')} / ${settled("")} > ${t.failedShare}`,
      for: `${t.failingForMinutes}m`,
      severity: "warning",
      summary: `More than ${t.failedShare * 100}% of the reads that settled in the last ${t.failedShareWindow} failed`,
      check: logs,
    },
  ];
}

export function filesAlertRules(namespace: string): string {
  const q = JSON.stringify;
  return [
    "# Rendered by deploy/pulumi/src/app/files-alerts.ts. Edit there, not here.",
    "groups:",
    "  - name: files",
    "    rules:",
    ...rules(namespace).flatMap((r) => [
      `      - alert: ${r.alert}`,
      `        expr: ${q(r.expr)}`,
      `        for: ${r.for}`,
      "        labels:",
      `          severity: ${r.severity}`,
      "        annotations:",
      `          summary: ${q(r.summary)}`,
      `          check: ${q(r.check)}`,
    ]),
    "",
  ].join("\n");
}
