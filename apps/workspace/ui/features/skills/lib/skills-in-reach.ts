import type { SkillCategoryListItem, SkillListItem } from '@/adapters/api/skills-client'
import type { listSkills } from '@/lib/skills/service'

export interface SkillsInReach {
  skills: SkillListItem[]
  categories: SkillCategoryListItem[]
}

/** What the server read, with its dates as the API sends them. */
export const skillsInReachOf = ({ skills, categories }: Awaited<ReturnType<typeof listSkills>>): SkillsInReach => ({
  categories,
  skills: skills.map((skill) => ({
    ...skill,
    createdAt: skill.createdAt?.toISOString() ?? null,
    updatedAt: skill.updatedAt?.toISOString() ?? null,
  })),
})
