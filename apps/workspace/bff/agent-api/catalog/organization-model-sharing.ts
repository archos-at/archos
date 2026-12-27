import { modelSharingSchema } from '@/lib/organizations/organization-wire'
import type { AgentOperation } from '../operation'

export const organizationModelSharing = [
  {
    name: 'organization-model-sharing-get',
    domain: 'organization',
    summary: 'Read whether open CAD models share their state',
    description:
      'Whether a CAD model somebody has open and linked to a project sends its state there by itself, and who switched that when (`choice`: never set, set before that was kept, or kept). Unset, it does. Any member may read. ' +
      'Change with control-change `act: model-sharing`.',
    method: 'GET',
    path: '/api/organization/model-sharing',
    load: () => import('@/app/api/organization/model-sharing/route'),
  },
  {
    name: 'organization-model-sharing-set',
    domain: 'organization',
    summary: 'Switch the sharing of open CAD models on or off',
    description:
      'Switches for the whole office whether linked CAD models send their state to their project. Off, nothing more is sent; what is in ' +
      'the projects stays. Needs org:settings:manage.',
    method: 'PUT',
    path: '/api/organization/model-sharing',
    body: modelSharingSchema,
    sensitivity: 'control',
    load: () => import('@/app/api/organization/model-sharing/route'),
  },
] as const satisfies readonly AgentOperation[]
