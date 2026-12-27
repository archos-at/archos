import { cadOfficeReportsSchema } from '@/lib/cad/machine-telemetry'
import type { AgentOperation } from '../operation'

export const organizationCadReports = [
  {
    name: 'organization-cad-reports-get',
    domain: 'organization',
    summary: 'Read what the office’s computers with Archicad report on how the connection is used',
    description:
      'The office’s choice (`level`): `on` the computers report how the connection is used and what went wrong, `errors` only what went ' +
      'wrong, `off` nothing beyond the connection itself. Unset, it is `on`. A computer whose own IT chose less reports less, as ' +
      'organization-get `view: computers` shows. `set` who chose when. Any member may read. Change it with organization-change ' +
      '`act: cad-reports`.',
    method: 'GET',
    path: '/api/organization/cad-reports',
    load: () => import('@/app/api/organization/cad-reports/route'),
  },
  {
    name: 'organization-cad-reports-set',
    domain: 'organization',
    summary: 'Choose what the office’s computers with Archicad report',
    description:
      'Sets it for every computer of the office at once: `{ level: on }`, `{ level: errors }` or `{ level: off }`. It holds from the ' +
      'next report on; a computer whose IT chose less keeps to that. Needs org:settings:manage; audited.',
    method: 'PUT',
    path: '/api/organization/cad-reports',
    body: cadOfficeReportsSchema,
    load: () => import('@/app/api/organization/cad-reports/route'),
  },
] as const satisfies readonly AgentOperation[]
