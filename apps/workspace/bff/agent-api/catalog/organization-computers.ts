import { z } from 'zod'
import type { AgentOperation } from '../operation'

const deviceParams = z.object({
  deviceId: z.guid().describe('The computer’s id (a UUID), from organization-get `view: computers`.'),
})

export const organizationComputers = [
  {
    name: 'organization-computers-get',
    domain: 'organization',
    summary: 'List the computers of the whole office whose Archicad is connected',
    description:
      'Every computer a member connected: whose it is, make and model, network name, when it was last seen, and the projects of the models ' +
      'last open on it (`hiddenProjects` counts those the caller may not open). `notConnected` names the people of the office without one. Needs org:members:manage. End one with organization-change `act: computer-end`.',
    method: 'GET',
    path: '/api/organization/computers',
    spansProjects: 'always',
    load: () => import('@/app/api/organization/computers/route'),
  },
  {
    name: 'organization-computer-end',
    domain: 'organization',
    summary: 'End the connection of one of the office’s computers, for example a stolen one',
    description:
      'The computer’s access is dead at once, nothing still on its way is carried out, and it comes back only when its person confirms it ' +
      'anew. It does not sign the person out of their browser: that they do in their profile under active sessions, or their membership ' +
      'is ended. Say so. Needs org:members:manage.',
    method: 'DELETE',
    path: '/api/organization/computers/[deviceId]',
    params: deviceParams,
    idempotent: true,
    load: () => import('@/app/api/organization/computers/[deviceId]/route'),
  },
  {
    name: 'organization-model-copies-get',
    domain: 'organization',
    summary: 'List which Archicad models leave a copy in which project',
    description:
      'Every Archicad model that belongs to a project: when its first copy came there, the newest copy, how many there are, the file they are ' +
      'versions of, and whether copying is on, paused or off for the office. `hidden` counts models in projects the caller may not open. ' +
      'Delete a model’s copies with cad-change `act: copies-delete`.',
    method: 'GET',
    path: '/api/organization/model-copies',
    spansProjects: 'always',
    load: () => import('@/app/api/organization/model-copies/route'),
  },
] as const satisfies readonly AgentOperation[]
