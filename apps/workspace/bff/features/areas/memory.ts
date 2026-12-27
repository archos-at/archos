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
    operations: [
      'personal-memory-list', 'memory-note-create', 'personal-memory-forget', 'personal-memory-update', 'personal-memory-delete',
      'personal-memory-topic-rename', 'personal-memory-topic-delete', 'personal-memory-clear',
    ],
    proof: 'ui/features/personal-memory/components/personal-memory-panel.spec.tsx',
  },
  'memory.project': {
    uses: [{ event: 'proposal_decided', where: { kind: ['memory'] } }],
    visits: ['/app/projects/[id]/settings/memory'],
    clicks: [
      'memory-project-add', 'memory-project-add-save', 'memory-project-pin', 'memory-project-confirm', 'memory-project-edit',
      'memory-project-delete',
    ],
    agentTools: ['ops__memory_note_create', 'ops__project_memory_create', 'ops__organization_memory_create'],
    operations: [
      'project-memory-list', 'project-memory-update', 'project-memory-delete', 'project-memory-topic-rename',
      'project-experience-extract',
    ],
    proof: 'ui/features/projects/components/project-memory-panel.spec.tsx',
  },
} as const satisfies Record<`memory.${string}`, Feature>
