import type { AgentOperation } from '../operation'

export const platformMaintenanceOperations = [
  {
    name: 'platform-kill-runs',
    domain: 'platform',
    summary: 'Kill switch: stop every running deep research',
    description:
      'Interrupts every running deep research in every organization, stops its worker and closes the run as `interrupted`. ' +
      'It cannot be undone and hits all tenants; use it only for a runaway cost or an outage. Returns what it stopped.',
    method: 'POST',
    path: '/api/platform/maintenance/kill-runs',
    destructive: true,
    load: () => import('@/app/api/platform/maintenance/kill-runs/route'),
  },
  {
    name: 'platform-vectors-reconcile',
    domain: 'platform',
    summary: 'Declare every document to the file service again',
    description:
      'Declares every document of every organization to the file service again, as the document catalog has it, ' +
      'so what is searchable agrees with the catalog. Deletes nothing and reads no file again. Returns the counts.',
    method: 'POST',
    path: '/api/platform/maintenance/reconcile-vectors',
    load: () => import('@/app/api/platform/maintenance/reconcile-vectors/route'),
  },
] as const satisfies readonly AgentOperation[]
