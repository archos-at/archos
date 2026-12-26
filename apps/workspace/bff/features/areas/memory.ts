import type { Feature } from '../feature'

export const MEMORY = {
  'memory.personal': {
    uses: ['personal_memory_changed'],
    visits: ['/app/memory'],
    clicks: [
      'memory-personal-add', 'memory-personal-add-save', 'memory-personal-pin', 'memory-personal-edit', 'memory-personal-delete',
      'memory-personal-clear',
    ],
    agentTools: ['ops__personal_memory_create', 'ops__personal_memory_forget'],
  },
  'memory.project': {
    uses: [{ event: 'proposal_decided', where: { kind: ['memory'] } }],
    visits: ['/app/projects/[id]/settings/memory'],
    clicks: [
      'memory-project-add', 'memory-project-add-save', 'memory-project-pin', 'memory-project-confirm', 'memory-project-edit',
      'memory-project-delete',
    ],
    agentTools: ['ops__memory_note_create', 'ops__project_memory_create', 'ops__organization_memory_create'],
  },
} as const satisfies Record<`memory.${string}`, Feature>
