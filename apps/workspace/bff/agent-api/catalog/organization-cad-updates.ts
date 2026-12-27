import { cadOfficeUpdatesSchema } from '@/lib/cad/update-wire'
import type { AgentOperation } from '../operation'

export const organizationCadUpdates = [
  {
    name: 'organization-cad-updates-get',
    domain: 'organization',
    summary: 'Read when the office’s computers take a new version of the Archicad connection',
    description:
      'The office’s choice (`choice.mode`): `automatic` a computer takes a new version as soon as it is out, `delayed` once it has been out ' +
      '`delayDays` days, `manual` only the version the office said yes to (`approvedVersion`); then the office is told of each computer ' +
      'that runs an older one. `newest` is the newest version there is and when it came out, `set` who chose when. Unset, it is ' +
      '`automatic`. What a computer’s own IT set comes on top, as organization-get `view: computers` shows. Any member may read. ' +
      'Change it with organization-change `act: cad-updates`.',
    method: 'GET',
    path: '/api/organization/cad-updates',
    load: () => import('@/app/api/organization/cad-updates/route'),
  },
  {
    name: 'organization-cad-updates-set',
    domain: 'organization',
    summary: 'Choose when the office’s computers take a new version of the Archicad connection, or say yes to one',
    description:
      'Sets the choice for the whole office: `{ mode: automatic }`, `{ mode: delayed, delayDays }` or `{ mode: manual, approvedVersion }`. ' +
      'To let the computers take the newest version under `manual`, send its `newest.version` from organization-get ' +
      '`view: cad-updates` as `approvedVersion`. A computer never goes to an earlier version this way. Needs org:settings:manage; audited.',
    method: 'PUT',
    path: '/api/organization/cad-updates',
    body: cadOfficeUpdatesSchema,
    load: () => import('@/app/api/organization/cad-updates/route'),
  },
] as const satisfies readonly AgentOperation[]
