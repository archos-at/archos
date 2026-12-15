import { z } from 'zod'
import type { Exposure } from './exposure.config'
import type { AgentOperation } from './operation'

const load = async () => ({})

export const FAKE_OPERATIONS: readonly AgentOperation[] = [
  {
    name: 'project-list',
    domain: 'projects',
    summary: 'List the projects the person can open',
    description: 'Returns every project the signed-in person is a member of. Call this first; its ids feed every project operation.',
    method: 'GET',
    path: '/api/projects',
    load,
  },
  {
    name: 'project-member-add',
    domain: 'projects',
    summary: 'Add a person to a project',
    description: 'Adds an organization member to a project with a role. The user id comes from organization-member-list.',
    method: 'POST',
    path: '/api/projects/[id]/members',
    params: z.object({ id: z.string().describe('The project id, from project-list.') }),
    body: z.object({ userId: z.string(), role: z.enum(['viewer', 'editor']) }).strict(),
    load,
  },
  {
    name: 'project-delete',
    domain: 'projects',
    summary: 'Delete a project',
    description: 'Deletes the project and everything in it. Cannot be undone. Ask the person first.',
    method: 'DELETE',
    path: '/api/projects/[id]',
    params: z.object({ id: z.string() }),
    load,
  },
  {
    name: 'workspace-search',
    domain: 'documents',
    summary: 'Search documents by words',
    description: 'A POST that only reads: finds documents whose text matches the query.',
    method: 'POST',
    path: '/api/search',
    body: z.object({ text: z.string().min(1) }),
    readOnly: true,
    load,
  },
  {
    name: 'project-folder-access-set',
    domain: 'folders',
    summary: 'Widen access to a folder',
    description: 'Grants a role access to a restricted folder. Changes who may read its documents.',
    method: 'POST',
    path: '/api/folders/[id]/access',
    params: z.object({ id: z.string() }),
    body: z.object({ role: z.string() }),
    sensitivity: 'access',
    load,
  },
]

export const platformOverviewCalls: Request[] = []

export const PLATFORM_FAKE_OPERATIONS: readonly AgentOperation[] = [
  {
    name: 'platform-overview-get',
    domain: 'platform',
    summary: 'Platform overview across all organizations',
    description: 'Every organization with its headline figures. Start here for organization ids.',
    method: 'GET',
    path: '/api/platform/overview',
    load: async () => ({
      GET: async (request: Request) => {
        platformOverviewCalls.push(request)
        return Response.json({ organizations: [] })
      },
    }),
  },
  {
    name: 'platform-model-defaults-update',
    domain: 'platform',
    summary: 'Set the fleet-wide default models',
    description: 'Replaces the complete set of default models; it moves every organization at once.',
    method: 'PUT',
    path: '/api/platform/model-defaults',
    destructive: true,
    load,
  },
  {
    name: 'platform-audit-portal-link',
    domain: 'platform',
    summary: 'Get an Admin Portal link to the platform audit log',
    description: 'Generates a short-lived Admin Portal link to the platform audit log; a credential.',
    method: 'POST',
    path: '/api/platform/audit-portal',
    idempotent: false,
    sensitivity: 'secret',
    load,
  },
]

export const FAKE_EXPOSURE: Readonly<Record<string, Exposure>> = {
  'project-list': { external: true, agent: true },
  'project-member-add': { external: true, agent: true },
  'project-delete': { external: true, agent: true },
  'workspace-search': { external: true, agent: true },
  'project-folder-access-set': { external: true, agent: false, reason: 'sensitive: Piloti never proposes it' },
  'platform-overview-get': { external: false, agent: false, platform: true },
  'platform-model-defaults-update': { external: false, agent: false, platform: true },
  'platform-audit-portal-link': { external: false, agent: false, platform: true },
}

export const PINNED_OPERATION: AgentOperation = {
  name: 'task-delegate',
  domain: 'tasks',
  summary: 'Hand a goal to a background run',
  description: 'Starts a run that works on the goal in the background and reports back in the conversation.',
  method: 'POST',
  path: '/api/projects/[id]/tasks/delegate',
  params: z.object({ id: z.string() }),
  body: z.object({ goal: z.string() }).strict(),
  load,
}

export const PINNED_EXPOSURE: Readonly<Record<string, Exposure>> = {
  'task-delegate': { external: true, agent: 'tool', agentWrites: 'direct', reason: 'the agent hands a goal on in the turn' },
}

export function withFakeExposure<T extends { EXPOSURE: Readonly<Record<string, Exposure>> }>(real: T): T {
  return { ...real, EXPOSURE: { ...real.EXPOSURE, ...FAKE_EXPOSURE } }
}
