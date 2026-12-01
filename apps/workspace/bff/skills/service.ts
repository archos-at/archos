import 'server-only'
import { canManageSkills } from '@/lib/authz/organizations'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { authorize } from '@/lib/authz/decide'
import type { Skill, SkillOrigin } from '@/lib/db/schema/jobs'
import type { PlatformSkillDelivery, PlatformSkillRow } from '@/lib/db/schema/platform-skills'
import * as repository from './repository'
import type { SkillReach } from './repository'
import {
  SCOPE_RANK,
  assertMayWrite,
  holderLabel,
  holderOf,
  holderOfInput,
  mayWrite,
  narrower,
  narrowestRow,
  reachFor,
  type SkillHolderScope,
} from './holders'
import * as categoryRepository from './skill-category-repository'
import { assertCategoryInScope, assertSkillsFeatureOn, toCategoryListItem } from './categories'
import * as platformRepository from './platform-repository'
import {
  CHAT_SKILL_AGENT,
  KNOWN_SKILL_AGENTS,
  METADATA_AGENTS,
  canonicalSkillAgent,
  isCuratedPlatformSkill,
  type CreateSkillInput,
  type PatchSkillInput,
  type SkillReachQuery,
  type SkillCategoryListItem,
  type SkillSnapshot,
} from './types'
import { operationScorer, queryLineMatcher } from '@/lib/text/operation-search'
import { findSkillNamed, readMetadata, skillNameFamily } from './legacy-names'
import { listPlatformSkills, type PlatformSkill } from './platform-skills'

export type { SkillHolderScope }
export {
  createSkillCategory,
  deleteSkillCategory,
  listSkillCategories,
  updateSkillCategory,
} from './categories'

export type SkillListItem = {
  id: string | null
  name: string
  description: string
  body: string
  metadata: Record<string, string>
  origin: SkillOrigin | 'platform'
  scope: SkillHolderScope
  projectId: string | null
  shadowedBy: SkillHolderScope | null
  canEdit: boolean
  enabled: boolean
  clonedFrom: string | null
  categoryId: string | null
  createdAt: Date | null
  updatedAt: Date | null
}

type CuratedSkill = Pick<PlatformSkill, 'name' | 'description' | 'body' | 'metadata'> & {
  id: string | null
  delivery: PlatformSkillDelivery | null
  revision: string
  categoryId: string | null
  collection?: string
}

type LivePlatformSkills = {
  offers: CuratedSkill[]
  machinery: CuratedSkill[]
  always: CuratedSkill[]
}

function fromFile(file: PlatformSkill): CuratedSkill {
  return {
    id: null,
    delivery: null,
    revision: '',
    name: file.name,
    description: file.description,
    body: file.body,
    metadata: { ...file.metadata },
    categoryId: null,
    collection: file.collection,
  }
}

function fromRow(row: PlatformSkillRow): CuratedSkill {
  return {
    id: row.id,
    delivery: row.delivery,
    revision: row.revision,
    name: row.name,
    description: row.description,
    body: row.body,
    metadata: { ...row.metadata },
    categoryId: row.categoryId ?? null,
  }
}

async function livePlatformSkills(): Promise<LivePlatformSkills> {
  const rows = await platformRepository.listPublishedRows()
  const rowNames = new Set(rows.map((row) => row.name))
  const offers = new Map<string, CuratedSkill>()
  const machinery: CuratedSkill[] = []
  for (const file of listPlatformSkills()) {
    if (rowNames.has(file.name)) continue
    if (isCuratedPlatformSkill(file.metadata)) offers.set(file.name, fromFile(file))
    else machinery.push(fromFile(file))
  }
  const always: CuratedSkill[] = []
  for (const row of rows) {
    if (row.delivery === 'always') always.push(fromRow(row))
    else offers.set(row.name, fromRow(row))
  }
  return { offers: [...offers.values()], machinery, always }
}

function alwaysNamesOf(always: readonly CuratedSkill[]): Set<string> {
  return new Set(always.flatMap((skill) => skillNameFamily(skill.name)))
}

async function assertNotAlwaysName(name: string): Promise<void> {
  const { always } = await livePlatformSkills()
  if (alwaysNamesOf(always).has(name)) {
    throw new ConflictError(`"${name}" is a skill every office has from the platform; choose another name.`)
  }
}

function platformToListItem(
  platform: CuratedSkill,
  enabled: boolean,
  categoryId: string | null,
  canEdit = false,
): SkillListItem {
  return {
    id: null,
    name: platform.name,
    description: platform.description,
    body: platform.body,
    metadata: { ...platform.metadata },
    origin: 'platform',
    scope: 'platform',
    projectId: null,
    shadowedBy: null,
    canEdit,
    enabled,
    clonedFrom: null,
    categoryId,
    createdAt: null,
    updatedAt: null,
  }
}

function fileOfferDefaultsOn(offer: CuratedSkill): boolean {
  if (offer.id !== null || !isCuratedPlatformSkill(offer.metadata)) return false
  return skillTargetsAgent(offer.metadata, CHAT_SKILL_AGENT)
}

function isActivated(
  activations: { skillName: string; enabled: boolean }[],
  offer: CuratedSkill,
): boolean {
  const row = activations.find((activation) => activation.skillName === offer.name)
  if (row) return row.enabled
  return fileOfferDefaultsOn(offer)
}

function orgToListItem(skill: Skill, canEdit: boolean): SkillListItem {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    body: skill.body,
    metadata: { ...skill.metadata },
    origin: skill.origin,
    scope: skill.scope,
    projectId: skill.projectId,
    shadowedBy: null,
    canEdit,
    enabled: skill.enabled,
    clonedFrom: skill.clonedFrom,
    categoryId: skill.categoryId,
    createdAt: skill.createdAt,
    updatedAt: skill.updatedAt,
  }
}

function fileOfferCategoryId(
  collection: string | undefined,
  platformCategories: SkillCategoryListItem[],
): string | null {
  if (!collection) return null
  const folded = collection.trim().toLowerCase()
  return (
    platformCategories.find(
      (category) => category.slug !== null && category.slug.toLowerCase() === folded,
    )?.id ?? null
  )
}

function markShadows(items: SkillListItem[], alwaysNames: ReadonlySet<string>): SkillListItem[] {
  const winner = new Map<string, SkillHolderScope>()
  const officeNames = new Set(items.filter((item) => item.scope === 'organization').map((item) => item.name))
  for (const item of items) {
    if (!item.enabled) continue
    const current = winner.get(item.name)
    if (!current || narrower(item.scope, current)) winner.set(item.name, item.scope)
  }
  return items.flatMap((item) => {
    if (item.scope === 'platform' && officeNames.has(item.name)) return []
    if (alwaysNames.has(item.name)) return [{ ...item, shadowedBy: 'platform' as const }]
    const top = winner.get(item.name)
    if (!top || top === item.scope || !narrower(top, item.scope)) return [item]
    return [{ ...item, shadowedBy: top }]
  })
}

export async function listSkills(
  session: AuthorizedSession,
  query: SkillReachQuery = {},
): Promise<{ skills: SkillListItem[]; categories: SkillCategoryListItem[] }> {
  assertSkillsFeatureOn(session)
  const reach = await reachFor(session, query.projectId)
  const [rows, activations, live, categoryRows, mayWriteProject] = await Promise.all([
    repository.listSkillsInReach(session.organizationId, reach),
    repository.listCuratedSkillActivations(session.organizationId),
    livePlatformSkills(),
    categoryRepository.listCategoriesForOrg(session.organizationId),
    reach.projectId ? mayWrite(session, { scope: 'project', projectId: reach.projectId }) : Promise.resolve(false),
  ])
  const categories = categoryRows.map(toCategoryListItem)
  const platformCategories = categories.filter((category) => category.scope === 'platform')
  const canManageOffice = canManageSkills(session)
  const items: SkillListItem[] = live.offers.map((offer) =>
    platformToListItem(
      offer,
      isActivated(activations, offer),
      offer.categoryId ?? fileOfferCategoryId(offer.collection, platformCategories),
      canManageOffice,
    ),
  )
  for (const row of rows) {
    const editable =
      row.scope === 'organization' ? canManageOffice : row.scope === 'user' ? row.ownerUserId === session.userId : mayWriteProject
    items.push(orgToListItem(row, editable))
  }
  return { skills: markShadows(items, alwaysNamesOf(live.always)), categories }
}

export async function setCuratedSkillEnabled(
  session: AuthorizedSession,
  name: string,
  enabled: boolean,
): Promise<{ skill: SkillListItem }> {
  assertSkillsFeatureOn(session)
  if (!canManageSkills(session)) throw new ForbiddenError('You need org skills management rights.')

  const live = await livePlatformSkills()
  const offer = alwaysNamesOf(live.always).has(name) ? undefined : findSkillNamed(live.offers, name)
  if (!offer) throw new NotFoundError(`Unknown platform skill "${name}".`)

  await repository.upsertCuratedSkillActivation({
    organizationId: session.organizationId,
    skillName: offer.name,
    enabled,
    updatedBy: session.userId,
    updatedByEmail: session.email,
  })
  const platformCategories = (
    await categoryRepository.listCategoriesForOrg(session.organizationId)
  )
    .map(toCategoryListItem)
    .filter((category) => category.scope === 'platform')
  const categoryId = offer.categoryId ?? fileOfferCategoryId(offer.collection, platformCategories)
  return { skill: platformToListItem(offer, enabled, categoryId, true) }
}

export type InvocableSkill = {
  name: string
  description: string
  origin: SkillOrigin | 'platform'
  scope: SkillHolderScope
}

export async function listInvocableSkills(
  session: AuthorizedSession,
  query: SkillReachQuery = {},
): Promise<{ skills: InvocableSkill[] }> {
  assertSkillsFeatureOn(session)
  const reach = await reachFor(session, query.projectId)
  const { skills } = await resolveSelectableSkills(session.organizationId, CHAT_SKILL_AGENT, reach)
  return {
    skills: skills
      .map(({ name, description, origin, scope }) => ({ name, description, origin, scope }))
      .sort((left, right) => left.name.localeCompare(right.name)),
  }
}

export const SKILL_SEARCH_LINES = 3
const SKILL_SEARCH_LINE_CHARS = 200

export type SkillSearchHit = {
  name: string
  description: string
  origin: SkillOrigin | 'platform'
  scope: SkillHolderScope
  lines: { line: number; text: string }[]
}

function matchingLines(body: string, matches: (line: string) => boolean): SkillSearchHit['lines'] {
  const hits: SkillSearchHit['lines'] = []
  const lines = body.split('\n')
  for (let index = 0; index < lines.length && hits.length < SKILL_SEARCH_LINES; index += 1) {
    const text = lines[index].trim()
    if (!text || !matches(text)) continue
    const cut = text.length > SKILL_SEARCH_LINE_CHARS ? `${text.slice(0, SKILL_SEARCH_LINE_CHARS - 1)}…` : text
    hits.push({ line: index + 1, text: cut })
  }
  return hits
}

export async function searchSkills(
  session: AuthorizedSession,
  query: string,
  limit: number,
  projectId?: string,
): Promise<{ skills: SkillSearchHit[]; total: number }> {
  assertSkillsFeatureOn(session)
  const reach = await reachFor(session, projectId)
  const { skills } = await resolveSelectableSkills(session.organizationId, undefined, reach)
  const searchable = skills.map((skill) => ({ skill, text: { name: skill.name, summary: skill.description, description: skill.body } }))
  const score = operationScorer(query, searchable.map((entry) => entry.text))
  const matchesLine = queryLineMatcher(query)
  const ranked = searchable
    .map((entry) => ({ skill: entry.skill, score: score(entry.text) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.skill.name.localeCompare(right.skill.name))
  return {
    total: ranked.length,
    skills: ranked.slice(0, limit).map(({ skill }) => ({
      name: skill.name,
      description: skill.description,
      origin: skill.origin,
      scope: skill.scope,
      lines: matchingLines(skill.body, matchesLine),
    })),
  }
}

export async function readSkill(
  session: AuthorizedSession,
  name: string,
  projectId?: string,
): Promise<{
  skill: { name: string; description: string; origin: SkillOrigin | 'platform'; scope: SkillHolderScope; body: string }
}> {
  assertSkillsFeatureOn(session)
  const reach = await reachFor(session, projectId)
  const { skills } = await resolveSelectableSkills(session.organizationId, undefined, reach)
  const wanted = name.trim().toLowerCase()
  const skill =
    skills.find((candidate) => candidate.name.toLowerCase() === wanted) ?? findSkillNamed(skills, wanted)
  if (!skill) throw new NotFoundError(`Unknown skill "${name}".`)
  return {
    skill: { name: skill.name, description: skill.description, origin: skill.origin, scope: skill.scope, body: skill.body },
  }
}

export async function createSkill(
  session: AuthorizedSession,
  input: CreateSkillInput,
): Promise<{ skill: Skill }> {
  assertSkillsFeatureOn(session)
  const holder = holderOfInput(session, input)
  await assertMayWrite(session, holder)

  const existing = await repository.findSkillByNameForHolder(input.name, session.organizationId, holder)
  if (existing) {
    throw new ConflictError(`A skill named "${input.name}" already exists in ${holderLabel(holder)}.`)
  }
  await assertNotAlwaysName(input.name)
  const categoryId = await assertCategoryInScope(session.organizationId, input.categoryId)

  const skill = await repository.insertSkill({
    organizationId: session.organizationId,
    scope: holder.scope,
    projectId: holder.scope === 'project' ? holder.projectId : null,
    ownerUserId: holder.scope === 'user' ? holder.userId : null,
    name: input.name,
    description: input.description,
    body: input.body,
    metadata: input.metadata ?? {},
    origin: input.clonedFrom ? 'platform-clone' : 'org',
    clonedFrom: input.clonedFrom ?? null,
    categoryId,
    enabled: input.enabled ?? true,
    createdBy: session.userId,
    createdByEmail: session.email,
  })
  return { skill }
}

async function findSkillYouMayRead(session: AuthorizedSession, skillId: string): Promise<Skill> {
  const existing = await repository.findSkill(skillId, session.organizationId)
  if (!existing) throw new NotFoundError('Skill not found.')
  const holder = holderOf(existing)
  if (holder.scope === 'user' && holder.userId !== session.userId) throw new NotFoundError('Skill not found.')
  if (holder.scope === 'project') await authorize(session, 'project:view', { type: 'project', id: holder.projectId })
  return existing
}

export async function updateSkill(
  session: AuthorizedSession,
  skillId: string,
  patch: PatchSkillInput,
): Promise<{ skill: Skill }> {
  assertSkillsFeatureOn(session)
  const existing = await findSkillYouMayRead(session, skillId)
  const holder = holderOf(existing)
  await assertMayWrite(session, holder)

  if (patch.name !== undefined && patch.name !== existing.name) {
    const other = await repository.findSkillByNameForHolder(patch.name, session.organizationId, holder)
    if (other) throw new ConflictError(`A skill named "${patch.name}" already exists in ${holderLabel(holder)}.`)
    await assertNotAlwaysName(patch.name)
  }

  const { categoryId, ...rest } = patch
  const skill = await repository.updateSkill(skillId, session.organizationId, {
    ...rest,
    ...(categoryId !== undefined
      ? { categoryId: await assertCategoryInScope(session.organizationId, categoryId) }
      : {}),
    updatedAt: new Date(),
  })
  if (!skill) throw new NotFoundError('Skill not found.')
  return { skill }
}

export async function deleteSkill(
  session: AuthorizedSession,
  skillId: string,
): Promise<{ deleted: true }> {
  assertSkillsFeatureOn(session)
  const existing = await findSkillYouMayRead(session, skillId)
  await assertMayWrite(session, holderOf(existing))
  await repository.deleteSkill(skillId, session.organizationId)
  return { deleted: true }
}

function snapshotOfPlatform(skill: CuratedSkill): SkillSnapshot {
  return {
    name: skill.name,
    description: skill.description,
    body: skill.body,
    metadata: { ...skill.metadata },
    origin: 'platform',
  }
}

export async function resolveSkillSnapshot(
  name: string,
  organizationId: string,
  reach: SkillReach = { userId: null, projectId: null },
): Promise<SkillSnapshot> {
  const live = await livePlatformSkills()
  const always = findSkillNamed(live.always, name)
  if (always) return snapshotOfPlatform(always)

  const orgSkill = narrowestRow(await repository.findSkillByNameInReach(name, organizationId, reach))
  if (orgSkill) {
    return {
      name: orgSkill.name,
      description: orgSkill.description,
      body: orgSkill.body,
      metadata: { ...orgSkill.metadata },
      origin: orgSkill.origin,
    }
  }
  const machinery = findSkillNamed(live.machinery, name)
  if (machinery) return { ...snapshotOfPlatform(machinery), metadata: {} }

  const offer = findSkillNamed(live.offers, name)
  if (offer) {
    const activations = await repository.listCuratedSkillActivations(organizationId)
    if (!isActivated(activations, offer)) {
      throw new NotFoundError(`Unknown skill "${name}".`)
    }
    return snapshotOfPlatform(offer)
  }
  throw new NotFoundError(`Unknown skill "${name}".`)
}

export type ResolvedSkillFile = { path: string; size: number; sha256: string; is_text: boolean }

export type ResolvedSkill = {
  id: string | null
  name: string
  description: string
  body: string
  metadata: Record<string, string>
  origin: SkillOrigin | 'platform'
  scope: SkillHolderScope
  delivery: PlatformSkillDelivery | null
  revision: string
  files: ResolvedSkillFile[]
}

const NO_REACH: SkillReach = { userId: null, projectId: null }

type Resolved = { skills: ResolvedSkill[]; machinery: ReadonlySet<string> }

async function resolveAll(
  organizationId: string | null,
  agent?: string,
  reach: SkillReach = NO_REACH,
): Promise<Resolved> {
  const [rows, activations, live] = await Promise.all([
    organizationId ? repository.listSkillsInReach(organizationId, reach) : Promise.resolve([]),
    organizationId ? repository.listCuratedSkillActivations(organizationId) : Promise.resolve([]),
    livePlatformSkills(),
  ])
  const byName = new Map<string, ResolvedSkill>()
  const put = (skill: CuratedSkill) => {
    if (agent && !skillTargetsAgent(skill.metadata, agent)) return
    byName.set(skill.name, {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      body: skill.body,
      metadata: { ...skill.metadata },
      origin: 'platform',
      scope: 'platform',
      delivery: skill.delivery,
      revision: skill.revision,
      files: [],
    })
  }

  const taken = organizationId ? live.offers.filter((offer) => isActivated(activations, offer)) : []
  for (const platform of [...taken, ...live.machinery]) put(platform)

  const narrowestLast = [...rows].sort((left, right) => SCOPE_RANK[left.scope] - SCOPE_RANK[right.scope])
  for (const row of narrowestLast) {
    if (!row.enabled) continue
    if (agent && !skillTargetsAgent(row.metadata, agent)) continue
    byName.set(row.name, {
      id: row.id,
      name: row.name,
      description: row.description,
      body: row.body,
      metadata: { ...row.metadata },
      origin: row.origin,
      scope: row.scope,
      delivery: null,
      revision: '',
      files: [],
    })
  }

  for (const skill of live.always) {
    if (agent && !skillTargetsAgent(skill.metadata, agent)) continue
    for (const name of skillNameFamily(skill.name)) byName.delete(name)
    put(skill)
  }

  const platformIds = [...byName.values()].flatMap((skill) => (skill.delivery !== null && skill.id ? [skill.id] : []))
  const manifests = await platformRepository.listPlatformSkillManifests(platformIds)
  const skills = [...byName.values()].map((skill) =>
    skill.delivery !== null && skill.id
      ? {
          ...skill,
          files: (manifests.get(skill.id) ?? []).map(({ path, size, sha256, isText }) => ({ path, size, sha256, is_text: isText })),
        }
      : skill,
  )
  const machinery = new Set([...live.machinery, ...live.always].map((skill) => skill.name))
  return { skills, machinery }
}

export async function resolveSkillsForAgent(
  organizationId: string | null,
  agent?: string,
  reach: SkillReach = NO_REACH,
): Promise<{ skills: ResolvedSkill[] }> {
  const { skills } = await resolveAll(organizationId, agent, reach)
  return { skills }
}

export async function resolveSelectableSkills(
  organizationId: string,
  agent?: string,
  reach: SkillReach = NO_REACH,
): Promise<{ skills: ResolvedSkill[] }> {
  const { skills, machinery } = await resolveAll(organizationId, agent, reach)
  return {
    skills: skills.filter((skill) => skill.origin !== 'platform' || !machinery.has(skill.name)),
  }
}

function skillTargetsAgent(metadata: Record<string, string>, agent: string): boolean {
  const raw = readMetadata(metadata, METADATA_AGENTS)
  if (!raw) return true
  const listed = raw
    .split(',')
    .map((part) => canonicalSkillAgent(part.trim()))
    .filter((part) => part.length > 0)
  const known = listed.filter((name) => (KNOWN_SKILL_AGENTS as readonly string[]).includes(name))
  return known.length === 0 || known.includes(canonicalSkillAgent(agent))
}
