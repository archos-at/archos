import { z } from 'zod'
import {
  createPlatformSkillSchema,
  importPlatformSkillSchema,
  patchPlatformSkillSchema,
  putPlatformSkillFilesSchema,
} from '@/lib/skills/types'
import type { AgentOperation, PersonConfirmation } from '../operation'

const skillParams = z.object({
  skillId: z.string().describe('The platform skill id, from platform-skill-list.'),
})

const IN_SKILLS_VIEW: PersonConfirmation = { decideAt: () => '/app/platform/skills' }

export const platformSkillOperations = [
  {
    name: 'platform-skill-list',
    domain: 'platform',
    summary: 'List the platform skills',
    description:
      'Every skill the platform offers to organizations, published or draft, with ids, `delivery`, `revision` and `fileCount`. Skill ids feed ' +
      'platform-skill-get, platform-skill-update and platform-skill-delete.',
    method: 'GET',
    path: '/api/platform/skills',
    load: () => import('@/app/api/platform/skills/route'),
  },
  {
    name: 'platform-skill-get',
    domain: 'platform',
    summary: 'Read a platform skill with all its files',
    description:
      'One platform skill as a folder: its fields, its `revision` and every file (`SKILL.md`, `references/`, `scripts/`, ' +
      '`assets/`) with `text`, or `base64` for a binary file. Send the `revision` back with platform-skill-files-put.',
    method: 'GET',
    path: '/api/platform/skills/[skillId]',
    params: skillParams,
    readOnly: true,
    load: () => import('@/app/api/platform/skills/[skillId]/route'),
  },
  {
    name: 'platform-skill-create',
    domain: 'platform',
    summary: 'Draft a platform skill',
    description:
      'Adds a skill (name, description, body) to the platform catalog as a draft, which no office sees; its SKILL.md is written ' +
      'from these fields. Publishing offers it to every organization, so it is the person’s own decision: call ' +
      'platform-skill-update with `published: true`, which asks them. `published: true` here is refused unless the person said ' +
      'yes in the app, and `delivery: always` is set only in the console. Category ids come from platform-skill-category-list.',
    method: 'POST',
    path: '/api/platform/skills',
    body: createPlatformSkillSchema,
    load: () => import('@/app/api/platform/skills/route'),
  },
  {
    name: 'platform-skill-update',
    domain: 'platform',
    summary: 'Edit or publish a platform skill',
    description:
      'Changes any field of a platform skill, including `published` and `categoryId` (null removes the category); a change to ' +
      'name, description, body or metadata rewrites its SKILL.md and keeps the other files. Send only the fields to change, and ' +
      '`revision` to refuse the write when the skill changed since you read it. A published skill keeps its name. An edit ' +
      'reaches every office running the skill at once, so the person decides it: the door asks them. `delivery: always` is set ' +
      'only in the console. Skill ids come from platform-skill-list.',
    method: 'PATCH',
    path: '/api/platform/skills/[skillId]',
    params: skillParams,
    body: patchPlatformSkillSchema,
    idempotent: true,
    personDecides: true,
    requiresPersonConfirmation: IN_SKILLS_VIEW,
    load: () => import('@/app/api/platform/skills/[skillId]/route'),
  },
  {
    name: 'platform-skill-files-put',
    domain: 'platform',
    summary: 'Replace the files of a platform skill',
    description:
      'Writes the whole folder of a platform skill in one step: every file, SKILL.md included; a file left out is deleted. Name, ' +
      'description, metadata and body are read from the new SKILL.md. `revision` is the one platform-skill-get returned; another ' +
      'revision is refused with 409. Each problem of the folder (layout, limits, frontmatter, a reference SKILL.md does not ' +
      'link, a country named in the text) comes back as a 422 list. Changing `scripts/` of a published skill is done only in ' +
      'the console. The person decides it: the door asks them.',
    method: 'PUT',
    path: '/api/platform/skills/[skillId]/files',
    params: skillParams,
    body: putPlatformSkillFilesSchema,
    idempotent: true,
    personDecides: true,
    requiresPersonConfirmation: IN_SKILLS_VIEW,
    load: () => import('@/app/api/platform/skills/[skillId]/files/route'),
  },
  {
    name: 'platform-skill-import',
    domain: 'platform',
    summary: 'Import a platform skill from a zip',
    description:
      'Reads a zip of one skill folder in the Agent Skills layout and adds it as an unpublished draft offer. With `replace: true` ' +
      'it replaces the files of the platform skill of that name instead, keeping whether it is published and its delivery; the ' +
      'person decides that. Folder problems come back as a 422 list.',
    method: 'POST',
    path: '/api/platform/skills/import',
    body: importPlatformSkillSchema,
    personDecidesWhen: (input) => (input.body as { replace?: unknown } | undefined)?.replace === true,
    requiresPersonConfirmation: IN_SKILLS_VIEW,
    load: () => import('@/app/api/platform/skills/import/route'),
  },
  {
    name: 'platform-skill-export',
    domain: 'platform',
    summary: 'Export a platform skill as a zip',
    description:
      'The folder of one platform skill as a zip named after the skill, returned as an attached resource (base64 `blob`) up to ' +
      '5 MiB; it imports again with platform-skill-import.',
    method: 'GET',
    path: '/api/platform/skills/[skillId]/export',
    params: skillParams,
    readOnly: true,
    binaryResponse: ['application/zip'],
    load: () => import('@/app/api/platform/skills/[skillId]/export/route'),
  },
  {
    name: 'platform-skill-delete',
    domain: 'platform',
    summary: 'Delete a platform skill',
    description:
      'Removes a skill from the platform catalog for every organization; the person decides it. Skill ids come from ' +
      'platform-skill-list. Prefer platform-skill-update with `published: false` to withdraw it reversibly.',
    method: 'DELETE',
    path: '/api/platform/skills/[skillId]',
    params: skillParams,
    destructive: true,
    personDecides: true,
    requiresPersonConfirmation: IN_SKILLS_VIEW,
    load: () => import('@/app/api/platform/skills/[skillId]/route'),
  },
] as const satisfies readonly AgentOperation[]
