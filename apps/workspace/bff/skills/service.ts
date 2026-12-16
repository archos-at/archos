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
  type CreateSkillInput,
  type PatchSkillInput,
  type SkillReachQuery,
  type SkillCategoryListItem,
  type SkillSnapshot,
} from './types'
import { operationScorer, queryLineMatcher } from '@/lib/text/operation-search'
import { findSkillNamed, readMetadata, skillNameFamily } from './legacy-names'
import { SKILL_MD, decodeText, serialiseSkillMd, sha256Hex } from './folder'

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

type CuratedSkill = {
  id: string
  name: string
  description: string
  body: string
  metadata: Record<string, string>
  delivery: PlatformSkillDelivery
  revision: string
  categoryId: string | null
}

type LivePlatformSkills = {
  offers: CuratedSkill[]
  always: CuratedSkill[]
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
  const skills = rows.map(fromRow)
  return {
    offers: skills.filter((skill) => skill.delivery !== 'always'),
    always: skills.filter((skill) => skill.delivery === 'always'),
  }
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

function isActivated(
  activations: { skillName: string; enabled: boolean }[],
  offer: CuratedSkill,
): boolean {
  return activations.find((activation) => activation.skillName === offer.name)?.enabled ?? false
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
  const canManageOffice = canManageSkills(session)
  const items: SkillListItem[] = live.offers.map((offer) =>
    platformToListItem(
      offer,
      isActivated(activations, offer),
      offer.categoryId,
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
  return { skill: platformToListItem(offer, enabled, offer.categoryId, true) }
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

export type SkillFileEntry = { path: string; size: number; sha256: string }

export type SkillSearchHit = {
  name: string
  description: string
  origin: SkillOrigin | 'platform'
  scope: SkillHolderScope
  metadata: Record<string, string>
  files: SkillFileEntry[]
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

async function readableSkills(session: AuthorizedSession, projectId?: string): Promise<ResolvedSkill[]> {
  assertSkillsFeatureOn(session)
  const reach = await reachFor(session, projectId)
  return (await resolveAll(session.organizationId, undefined, reach)).skills
}

function skillDocumentOf(skill: ResolvedSkill): string {
  return serialiseSkillMd({ name: skill.name, description: skill.description, metadata: skill.metadata }, skill.body)
}

function manifestOf(skill: ResolvedSkill): SkillFileEntry[] {
  const document = skillDocumentOf(skill)
  return [
    { path: SKILL_MD, size: Buffer.byteLength(document, 'utf8'), sha256: sha256Hex(document) },
    ...skill.files.filter((file) => file.path !== SKILL_MD).map(({ path, size, sha256 }) => ({ path, size, sha256 })),
  ]
}

export async function searchSkills(
  session: AuthorizedSession,
  query: string,
  limit: number,
  projectId?: string,
): Promise<{ skills: SkillSearchHit[]; total: number }> {
  const skills = await readableSkills(session, projectId)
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
      metadata: { ...skill.metadata },
      files: manifestOf(skill),
      lines: matchingLines(skill.body, matchesLine),
    })),
  }
}

async function findReadableSkill(session: AuthorizedSession, name: string, projectId?: string): Promise<ResolvedSkill> {
  const skills = await readableSkills(session, projectId)
  const wanted = name.trim().toLowerCase()
  const skill =
    skills.find((candidate) => candidate.name.toLowerCase() === wanted) ?? findSkillNamed(skills, wanted)
  if (!skill) throw new NotFoundError(`Unknown skill "${name}".`)
  return skill
}

export async function readSkill(
  session: AuthorizedSession,
  name: string,
  projectId?: string,
): Promise<{
  skill: {
    name: string
    description: string
    origin: SkillOrigin | 'platform'
    scope: SkillHolderScope
    metadata: Record<string, string>
    files: SkillFileEntry[]
    body: string
  }
}> {
  const skill = await findReadableSkill(session, name, projectId)
  return {
    skill: {
      name: skill.name,
      description: skill.description,
      origin: skill.origin,
      scope: skill.scope,
      metadata: { ...skill.metadata },
      files: manifestOf(skill),
      body: skill.body,
    },
  }
}

export type SkillFileRead = SkillFileEntry & { skill: string } & ({ text: string } | { base64: string })

export async function readSkillFile(
  session: AuthorizedSession,
  name: string,
  path: string,
  projectId?: string,
): Promise<{ file: SkillFileRead }> {
  const skill = await findReadableSkill(session, name, projectId)
  const entry = manifestOf(skill).find((file) => file.path === path)
  if (!entry) {
    const held = manifestOf(skill).map((file) => file.path).join(', ')
    throw new NotFoundError(`The skill ${skill.name} holds no file "${path}"; it holds ${held}.`)
  }
  if (path === SKILL_MD) return { file: { skill: skill.name, ...entry, text: skillDocumentOf(skill) } }
  const stored = skill.id ? await platformRepository.findPlatformSkillFile(skill.id, path) : null
  if (!stored) throw new NotFoundError(`The file "${path}" of ${skill.name} changed while it was read; read the skill again.`)
  const text = stored.isText ? decodeText(stored.content) : null
  const read = { skill: skill.name, path: stored.path, size: stored.size, sha256: stored.sha256 }
  return { file: text !== null ? { ...read, text } : { ...read, base64: Buffer.from(stored.content).toString('base64') } }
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

type Resolved = { skills: ResolvedSkill[]; always: ReadonlySet<string> }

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
  for (const platform of taken) put(platform)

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
  return { skills, always: new Set(live.always.map((skill) => skill.name)) }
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
  const { skills, always } = await resolveAll(organizationId, agent, reach)
  return {
    skills: skills.filter((skill) => skill.origin !== 'platform' || !always.has(skill.name)),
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
