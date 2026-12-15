import { z } from 'zod'
import { memoryTopicField } from '@/lib/memory-topics/wire'
import { PERSONAL_MEMORY_KINDS } from '@/lib/personal-memory/vocabulary'
import { supersedesContentField } from '@/lib/projects/agent-memory-wire'
import { PROJECT_MEMORY_CONFIDENCES, PROJECT_MEMORY_KINDS } from '@/lib/projects/memory-vocabulary'

export const MEMORY_SCOPES = ['project', 'personal', 'organization'] as const
export type MemoryScope = (typeof MEMORY_SCOPES)[number]

const SHARED_KINDS: ReadonlySet<string> = new Set(PROJECT_MEMORY_KINDS)
const PERSONAL_KINDS: ReadonlySet<string> = new Set(PERSONAL_MEMORY_KINDS)

const NOTE_KINDS = [...PROJECT_MEMORY_KINDS, 'profile'] as const

export const memoryNoteEnvelopeSchema = z.object({
  scope: z
    .enum(MEMORY_SCOPES)
    .describe(
      'Who reads the note, decided by what it is about. `personal`: the person asking, only they read it (a preference ' +
        'that may be theirs or the team’s is theirs). `project`: this project, its members read it. `organization`: a ' +
        'convention for every project, everyone in the organization reads it.',
    ),
  projectId: z.string().uuid().optional().describe('The project of a `project` note, from project-list.'),
})

const noteFields = memoryNoteEnvelopeSchema.extend({
    kind: z
      .enum(NOTE_KINDS)
      .describe(
        '`decision`, `constraint`, `open_question`, `derived_fact` or `preference` for a project or organization note; ' +
          '`preference` (how the person wants the agent to work) or `profile` (their role, responsibilities, recurring ' +
          'topics) for a personal one.',
      ),
    content: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .describe(
        'One self-contained sentence, max 2000 characters. A personal note without the person’s name or the third person. ' +
          'Never a secret (password, key, account or identity number), general building-code knowledge, or a ' +
          'restatement of the conversation.',
      ),
    confidence: z.enum(PROJECT_MEMORY_CONFIDENCES).optional().describe('Project and organization notes only.'),
    pinned: z.boolean().optional().describe('A pinned note reaches every turn first.'),
    topic: memoryTopicField.optional(),
    supersedesContent: supersedesContentField
      .optional()
      .describe(
        'Project and organization notes only: the note this one corrects, quoted verbatim from the memory shown to you, ' +
          'without its [kind] tag and quotes; it is retired. A personal note is corrected by removing it with ' +
          'personal-memory-forget first.',
      ),
})

type NoteFields = Omit<z.infer<typeof noteFields>, 'pinned'>

function scopeRules(note: NoteFields, ctx: z.RefinementCtx): void {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (note.scope === 'project' && !note.projectId) issue('projectId', 'a project note names its project')
    if (note.scope !== 'project' && note.projectId) issue('projectId', 'only a project note names a project')
    if (note.scope === 'personal') {
      if (!PERSONAL_KINDS.has(note.kind)) issue('kind', 'a personal note is a preference or a profile')
      if (note.confidence) issue('confidence', 'a personal note has no confidence')
      if (note.supersedesContent) {
        issue('supersedesContent', 'a personal note is corrected by removing it with personal-memory-forget first')
      }
    } else if (!SHARED_KINDS.has(note.kind)) {
      issue('kind', 'a profile is about a person and goes to scope personal')
    }
}

export const memoryNoteBodySchema = noteFields.superRefine(scopeRules)

export const agentMemoryNoteBodySchema = noteFields.omit({ pinned: true }).superRefine(scopeRules)
