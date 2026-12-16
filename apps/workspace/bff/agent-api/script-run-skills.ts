import 'server-only'

import { ApiError } from '@/lib/api/errors'
import { withTenant } from '@/lib/db/tenant-context'
import { findSkillNamed } from '@/lib/skills/legacy-names'
import { readPublishedSkillFiles } from '@/lib/skills/platform-service'
import { type ResolvedSkill, resolveSkillsForAgent } from '@/lib/skills/service'
import type { AgentPrincipal } from './principal'

export const RUN_SKILLS_ROOT = '/workspace/skills/'

const NAMED_SKILL = /\/workspace\/skills\/([A-Za-z0-9][A-Za-z0-9_-]*)\//g

const SCRIPT = /\.(?:js|mjs|ts|py)$/

type WireFile = { path: string; base64: string }

export interface MountedSkills {
  files: WireFile[]
  skills: string[]
  leftOut: Record<string, string>
}

export const NO_SKILLS: MountedSkills = Object.freeze({ files: [], skills: [], leftOut: {} })

export function namedSkills(text: string): string[] {
  return [...new Set([...text.matchAll(NAMED_SKILL)].map(([, name]) => name as string))]
}

function importedSkills(files: readonly WireFile[]): string[] {
  const scripts = files.filter(({ path }) => SCRIPT.test(path))
  return namedSkills(scripts.map(({ base64 }) => Buffer.from(base64, 'base64').toString('utf8')).join('\n'))
}

function withFiles(skill: ResolvedSkill): skill is ResolvedSkill & { id: string } {
  return skill.delivery !== null && skill.id !== null && skill.revision !== '' && skill.files.length > 0
}

function bytesOf(files: readonly WireFile[]): number {
  return files.reduce((sum, { base64 }) => sum + Buffer.byteLength(base64, 'base64'), 0)
}

async function folderOf(skill: ResolvedSkill): Promise<WireFile[] | string> {
  if (!withFiles(skill)) return 'it holds no files beside its SKILL.md'
  try {
    return (await readPublishedSkillFiles(skill.id, skill.revision)).files
  } catch (error) {
    if (error instanceof ApiError) return error.message
    console.error('[mcp] script-run could not read a skill’s files', error)
    return 'its files could not be fetched'
  }
}

async function inReach(organizationId: string, userId: string): Promise<ResolvedSkill[] | null> {
  try {
    return (await resolveSkillsForAgent(organizationId, undefined, { userId, projectId: null })).skills
  } catch (error) {
    console.error('[mcp] script-run could not resolve the skills in reach', error)
    return null
  }
}

export async function skillsForRun(principal: AgentPrincipal, source: string, budgetBytes: number): Promise<MountedSkills> {
  const wanted = namedSkills(source)
  if (wanted.length === 0) return NO_SKILLS
  const { organizationId, userId } = principal.session
  return withTenant({ organizationId, userId }, async () => {
    const skills = await inReach(organizationId, userId)
    if (!skills) return { files: [], skills: [], leftOut: Object.fromEntries(wanted.map((name) => [name, 'the skills could not be read'])) }
    const mounted: MountedSkills = { files: [], skills: [], leftOut: {} }
    let left = budgetBytes
    for (let name = wanted.shift(); name !== undefined; name = wanted.shift()) {
      const skill = findSkillNamed(skills, name)
      if (!skill) {
        mounted.leftOut[name] ??= 'no skill of this name is in reach'
        continue
      }
      if (mounted.skills.includes(skill.name) || skill.name in mounted.leftOut) continue
      const folder = await folderOf(skill)
      if (typeof folder === 'string') {
        mounted.leftOut[skill.name] = folder
        continue
      }
      const size = bytesOf(folder)
      if (size > left) {
        mounted.leftOut[skill.name] = `its ${size} bytes do not fit beside this run’s other inputs`
        continue
      }
      left -= size
      mounted.skills.push(skill.name)
      mounted.files.push(...folder.map(({ path, base64 }) => ({ path: `${RUN_SKILLS_ROOT}${skill.name}/${path}`, base64 })))
      wanted.push(...importedSkills(folder))
    }
    return mounted
  })
}
