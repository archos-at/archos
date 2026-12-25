import { z } from 'zod'
import {
  skillReachQuerySchema,
  skillReadQuerySchema,
  createCategorySchema,
  createSkillSchema,
  curatedSkillActivationSchema,
  patchCategorySchema,
  patchSkillSchema,
  reviewSkillSchema,
  skillSearchQuerySchema,
} from '@/lib/skills/types'
import type { AgentOperation } from '../operation'

const skillParams = z.object({ skillId: z.string().describe('The skill id, from skill-get `view: list`.') })
const categoryParams = z.object({
  categoryId: z.string().describe('The org skill category id, from skill-get `view: categories`.'),
})

export const skillsOperations = [
  {
    name: 'skill-list',
    domain: 'skills',
    summary: 'List the skills in reach',
    description:
      'Every skill you can see: the platform’s, the office’s, yours and, with `projectId`, the project’s. Each row ' +
      'has `scope`, `enabled`, `canEdit` and `shadowedBy` when a narrower skill of that name wins (project, yours, ' +
      'office, platform). Ids feed skill-change `act: update` and `act: delete`; names feed task-change `act: create`.',
    method: 'GET',
    path: '/api/skills',
    query: skillReachQuerySchema,
    load: () => import('@/app/api/skills/route'),
  },
  {
    name: 'skill-search',
    domain: 'skills',
    summary: 'Find the office’s procedures for a task',
    description:
      'Skills are the office’s ways of working and the platform’s ways of making PowerPoint, Word, Excel and PDF ' +
      'files: search them before office work. Ranks every skill you may read (yours, the office’s and the platform’s, the ' +
      'always-on ones included) by name, description, then body, with each hit’s `files` and up to three matching ' +
      'body lines. With words, `best` is the top match in full: its `body` and the `preferredCards` its author chose. With ' +
      '`projectId`, the project’s too. Read one with skill-get.',
    method: 'GET',
    path: '/api/skills/search',
    query: skillSearchQuerySchema,
    load: () => import('@/app/api/skills/search/route'),
  },
  {
    name: 'skill-get',
    domain: 'skills',
    summary: 'Read one of the office’s procedures',
    description:
      'One skill by name: its full Markdown body and its `files` (SKILL.md, and the scripts and ' +
      'references beside it); `file` reads one of them. Pass the `projectId` you searched with, so the project’s ' +
      'skill of that name wins. Read it before the work it describes.',
    method: 'GET',
    path: '/api/skills/by-name/[name]',
    query: skillReadQuerySchema,
    params: z.object({ name: z.string().describe('The skill name, from `view: search`.') }),
    load: () => import('@/app/api/skills/by-name/[name]/route'),
  },
  {
    name: 'skill-invocable-list',
    domain: 'skills',
    summary: 'List the skills a conversation turn may invoke',
    description:
      'Name and description of each skill this member may invoke in a turn: the composer’s "/" menu. With ' +
      '`projectId`, the project’s too.',
    method: 'GET',
    path: '/api/skills/invocable',
    query: skillReachQuerySchema,
    load: () => import('@/app/api/skills/invocable/route'),
  },
  {
    name: 'skill-create',
    domain: 'skills',
    summary: 'Write a skill for yourself, the office or a project',
    description:
      'Create a way of working (steps, checks, questions, deliverables), never a country’s rules. `scope`: `user` ' +
      '(only you), `organization` (default; needs org:skills:manage) or `project` with `projectId` (needs ' +
      'project:skills:manage). A lowercase hyphenated `name` unique in its scope, `description` and Markdown `body`.',
    method: 'POST',
    path: '/api/skills',
    body: createSkillSchema,
    load: () => import('@/app/api/skills/route'),
  },
  {
    name: 'skill-update',
    domain: 'skills',
    summary: 'Change a skill',
    description:
      'Patch a skill’s fields; `categoryId: null` removes its category. Needs your own skill, ' +
      'org:skills:manage for the office’s or project:skills:manage for a project’s.',
    method: 'PATCH',
    destructive: true,
    path: '/api/skills/[skillId]',
    params: skillParams,
    body: patchSkillSchema,
    idempotent: true,
    load: () => import('@/app/api/skills/[skillId]/route'),
  },
  {
    name: 'skill-delete',
    domain: 'skills',
    summary: 'Delete a skill',
    description:
      'Delete a skill you may change. Tasks keep their copy. To keep it but switch it off, use `act: update` with ' +
      '`enabled: false`.',
    method: 'DELETE',
    path: '/api/skills/[skillId]',
    params: skillParams,
    load: () => import('@/app/api/skills/[skillId]/route'),
  },
  {
    name: 'skill-curated-set-enabled',
    domain: 'skills',
    summary: 'Switch a platform skill on or off',
    description:
      'Turn a platform-curated skill on or off for this organization. Addressed by NAME (from skill-get `view: list`), because ' +
      'a platform skill has no id; only curated skills can be switched, never the pipeline’s own machinery. ' +
      'Needs org:skills:manage.',
    method: 'PATCH',
    path: '/api/skills/curated/[name]',
    params: z.object({ name: z.string().describe('The platform skill name, from skill-get `view: list`.') }),
    body: curatedSkillActivationSchema,
    idempotent: true,
    load: () => import('@/app/api/skills/curated/[name]/route'),
  },
  {
    name: 'skill-review',
    startsModel: true,
    domain: 'skills',
    summary: 'Have the reviewer critique a skill draft',
    description:
      'Ask the backend reviewer what is wrong with a skill draft. Send whatever of `name`, `description` and `body` ' +
      'exists; an incomplete draft is fine. Answers 200 with `{ findings, error? }`; null findings means no review ' +
      'this time, not a pass. Changes nothing.',
    method: 'POST',
    path: '/api/skills/review',
    body: reviewSkillSchema,
    readOnly: true,
    load: () => import('@/app/api/skills/review/route'),
  },
  {
    name: 'skill-category-list',
    domain: 'skills',
    summary: 'List the skill categories',
    description:
      'Platform categories first (read-only), then the organization’s. Ids feed skill-change `act: update` and the category ' +
      'operations.',
    method: 'GET',
    path: '/api/skill-categories',
    load: () => import('@/app/api/skill-categories/route'),
  },
  {
    name: 'skill-category-create',
    domain: 'skills',
    summary: 'Create a skill category',
    description:
      'Add an organization category: `name`, optional `description` and `sortOrder`. Needs org:skills:manage.',
    method: 'POST',
    path: '/api/skill-categories',
    body: createCategorySchema,
    load: () => import('@/app/api/skill-categories/route'),
  },
  {
    name: 'skill-category-update',
    domain: 'skills',
    summary: 'Edit a skill category',
    description:
      'Rename, re-describe or re-order an organization category (a platform one is 404). Needs org:skills:manage.',
    method: 'PATCH',
    path: '/api/skill-categories/[categoryId]',
    params: categoryParams,
    body: patchCategorySchema,
    idempotent: true,
    load: () => import('@/app/api/skill-categories/[categoryId]/route'),
  },
  {
    name: 'skill-category-delete',
    domain: 'skills',
    summary: 'Delete a skill category',
    description:
      'Remove an organization category (a platform one is 404). Needs org:skills:manage.',
    method: 'DELETE',
    path: '/api/skill-categories/[categoryId]',
    params: categoryParams,
    load: () => import('@/app/api/skill-categories/[categoryId]/route'),
  },
] as const satisfies readonly AgentOperation[]
