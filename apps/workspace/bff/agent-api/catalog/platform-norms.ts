import { verifyNormRequestSchema } from '@/lib/norms/schemas'
import type { AgentOperation } from '../operation'

export const platformNormOperations = [
  {
    name: 'platform-norm-registry-get',
    domain: 'platform',
    summary: 'Read the norm registry',
    description:
      'The registry of building-law norms the agent cites, with its version number. It takes no edits: norms change through ' +
      'a change request (platform-knowledge-change-request-create).',
    method: 'GET',
    path: '/api/platform/norms',
    load: () => import('@/app/api/platform/norms/route'),
  },
  {
    name: 'platform-norm-verify',
    domain: 'platform',
    summary: 'Check a norm against the legal source',
    description:
      'Looks a norm up by title and application and returns the candidates the legal source offers, so an entry can be ' +
      'confirmed before it enters the registry. Changes nothing.',
    method: 'POST',
    path: '/api/platform/norms/verify',
    body: verifyNormRequestSchema,
    readOnly: true,
    load: () => import('@/app/api/platform/norms/verify/route'),
  },
] as const satisfies readonly AgentOperation[]
