import 'server-only'
import { canManageSkills } from '@/lib/authz/organizations'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { SkillCategoryRow } from '@/lib/db/schema/skill-categories'
import * as categoryRepository from './skill-category-repository'
import type { CreateCategoryInput, PatchCategoryInput, SkillCategoryListItem } from './types'

export function assertSkillsFeatureOn(session: AuthorizedSession): void {
  if (requireSkillsEnabled(session)) {
    throw new ForbiddenError('Agent Skills is disabled.')
  }
}

export function toCategoryListItem(row: SkillCategoryRow): SkillCategoryListItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    slug: row.slug,
    sortOrder: row.sortOrder,
    scope: row.organizationId === null ? 'platform' : 'org',
  }
}

export async function assertCategoryInScope(
  organizationId: string,
  categoryId: string | null | undefined,
): Promise<string | null> {
  if (categoryId === undefined || categoryId === null) return null
  const category = await categoryRepository.findCategoryInScope(categoryId, organizationId)
  if (!category) throw new NotFoundError('Skill category not found.')
  return category.id
}

export async function listSkillCategories(
  session: AuthorizedSession,
): Promise<{ categories: SkillCategoryListItem[] }> {
  assertSkillsFeatureOn(session)
  const rows = await categoryRepository.listCategoriesForOrg(session.organizationId)
  return { categories: rows.map(toCategoryListItem) }
}

export async function createSkillCategory(
  session: AuthorizedSession,
  input: CreateCategoryInput,
): Promise<{ category: SkillCategoryListItem }> {
  assertSkillsFeatureOn(session)
  if (!canManageSkills(session)) throw new ForbiddenError('You need org skills management rights.')

  const existing = await categoryRepository.findOrgCategoryByName(input.name, session.organizationId)
  if (existing) {
    throw new ConflictError(`A category named "${input.name}" already exists in this organization.`)
  }
  const own = await categoryRepository.listOrgCategories(
    session.organizationId,
    categoryRepository.CATEGORIES_LIST_LIMIT + 1,
  )
  if (own.length >= categoryRepository.CATEGORIES_LIST_LIMIT) {
    throw new ConflictError(
      `Category limit reached (${categoryRepository.CATEGORIES_LIST_LIMIT}). Remove an unused category before adding another.`
    )
  }
  const row = await categoryRepository.insertCategory(
    categoryRepository.orgCategoryValues(session.organizationId, {
      name: input.name,
      description: input.description ?? null,
      sortOrder: input.sortOrder ?? 0,
      createdBy: session.userId,
      createdByEmail: session.email,
    }),
  )
  return { category: toCategoryListItem(row) }
}

export async function updateSkillCategory(
  session: AuthorizedSession,
  categoryId: string,
  patch: PatchCategoryInput,
): Promise<{ category: SkillCategoryListItem }> {
  assertSkillsFeatureOn(session)
  if (!canManageSkills(session)) throw new ForbiddenError('You need org skills management rights.')

  const existing = await categoryRepository.findOrgCategory(categoryId, session.organizationId)
  if (!existing) throw new NotFoundError('Skill category not found.')

  if (patch.name !== undefined && patch.name !== existing.name) {
    const other = await categoryRepository.findOrgCategoryByName(patch.name, session.organizationId)
    if (other) {
      throw new ConflictError(`A category named "${patch.name}" already exists in this organization.`)
    }
  }
  return saveCategoryPatch(categoryId, patch)
}

export async function saveCategoryPatch(
  categoryId: string,
  patch: PatchCategoryInput,
): Promise<{ category: SkillCategoryListItem }> {
  const row = await categoryRepository.updateCategory(categoryId, {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
    updatedAt: new Date(),
  })
  if (!row) throw new NotFoundError('Skill category not found.')
  return { category: toCategoryListItem(row) }
}

export async function deleteSkillCategory(
  session: AuthorizedSession,
  categoryId: string,
): Promise<{ deleted: true }> {
  assertSkillsFeatureOn(session)
  if (!canManageSkills(session)) throw new ForbiddenError('You need org skills management rights.')

  const existing = await categoryRepository.findOrgCategory(categoryId, session.organizationId)
  if (!existing) throw new NotFoundError('Skill category not found.')
  await categoryRepository.deleteCategory(categoryId)
  return { deleted: true }
}
