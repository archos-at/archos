/**
 * @vitest-environment node
 *
 * Platform → Skills: the fleet-wide catalogue, every skill a folder (ADR-0206).
 *
 * There is no authorization test here on purpose. This service takes no session
 * and makes no authorization claim: the platform-owner gate lives in
 * `platformApiRoute`, which runs BEFORE the handler (ADR-0016/0038), and
 * asserting it here would test a mock rather than the gate.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./platform-repository', () => ({
  listPlatformSkillRows: vi.fn(),
  findPlatformSkillRow: vi.fn(),
  findPlatformSkillRowByName: vi.fn(),
  listPlatformSkillFiles: vi.fn(),
  listPlatformSkillManifests: vi.fn(),
  insertPlatformSkillFolder: vi.fn(),
  updatePlatformSkillFolder: vi.fn(),
  deletePlatformSkillRow: vi.fn(),
}))

vi.mock('./skill-category-repository', () => ({
  CATEGORIES_LIST_LIMIT: 100,
  listPlatformSkillCategories: vi.fn(),
  findPlatformSkillCategory: vi.fn(),
  findPlatformSkillCategoryByName: vi.fn(),
  insertCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}))

import { unzipSync, zipSync } from 'fflate'
import * as repository from './platform-repository'
import * as categoryRepository from './skill-category-repository'
import { LEGACY_PLATFORM_SKILL_NAMES } from './legacy-brand-names'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { PlatformSkillRow } from '@/lib/db/schema/platform-skills'
import { SkillFolderInvalidError, folderRevision, parseSkillMd, sha256Hex } from './folder'
import {
  createPlatformSkill,
  createPlatformSkillCategory,
  deletePlatformSkill,
  deletePlatformSkillCategory,
  exportPlatformSkill,
  getPlatformSkill,
  importPlatformSkill,
  listPlatformSkillCategories,
  listPlatformSkills,
  putPlatformSkillFiles,
  readPublishedSkillFiles,
  updatePlatformSkill,
  updatePlatformSkillCategory,
} from './platform-service'

const author = { userId: 'user_1', email: 'owner@example.com' }
const AGENT = { viaAgent: true }
const NAME = 'fire-check'

const encoder = new TextEncoder()

function skillMdOf(name = NAME, body = 'Act as a fire-safety reviewer.'): string {
  return `---\nname: ${name}\ndescription: Checks the project against the fire rules.\nlicense: MIT\n---\n\n${body}\n`
}

function stored(path: string, text: string | Uint8Array) {
  const content = typeof text === 'string' ? encoder.encode(text) : text
  return { path, content, size: content.byteLength, sha256: sha256Hex(content), isText: typeof text === 'string' }
}

const STORED = [stored('SKILL.md', skillMdOf()), stored('scripts/run.mjs', 'export default 1')]

function makeRow(overrides: Partial<PlatformSkillRow> = {}): PlatformSkillRow {
  return {
    id: 'ps-1',
    name: NAME,
    description: 'Checks the project against the fire rules.',
    body: 'Act as a fire-safety reviewer.',
    metadata: {},
    published: false,
    delivery: 'offer',
    revision: folderRevision(STORED),
    categoryId: null,
    createdBy: 'user_1',
    createdByEmail: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  }
}

function makeCategory(
  overrides: Partial<{
    id: string
    name: string
    description: string | null
    slug: string | null
    sortOrder: number
  }> = {}
) {
  return {
    id: 'cat-1',
    organizationId: null,
    name: 'Recherche',
    description: null,
    slug: 'research',
    sortOrder: 0,
    createdBy: 'owner',
    createdByEmail: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  }
}

function insertedFolder() {
  return vi.mocked(repository.insertPlatformSkillFolder).mock.calls[0]!
}

function updatedFolder() {
  return vi.mocked(repository.updatePlatformSkillFolder).mock.calls[0]!
}

function skillMdWritten(files: readonly { path: string; bytes: Uint8Array }[] | null): string {
  return new TextDecoder().decode(files?.find((file) => file.path === 'SKILL.md')?.bytes)
}

beforeEach(() => {
  vi.mocked(repository.findPlatformSkillRowByName).mockResolvedValue(null)
  vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(null)
  vi.mocked(repository.listPlatformSkillFiles).mockResolvedValue(STORED)
  vi.mocked(repository.insertPlatformSkillFolder).mockImplementation(async (values) =>
    makeRow(values as Partial<PlatformSkillRow>)
  )
  vi.mocked(repository.updatePlatformSkillFolder).mockImplementation(async (_id, values) =>
    makeRow(values as Partial<PlatformSkillRow>)
  )
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('listPlatformSkills', () => {
  it('returns the whole catalogue, drafts included, each with its revision and file count', async () => {
    vi.mocked(repository.listPlatformSkillRows).mockResolvedValue([
      makeRow(),
      makeRow({ id: 'ps-2', name: 'energy-check', published: true }),
    ])
    vi.mocked(repository.listPlatformSkillManifests).mockResolvedValue(
      new Map([['ps-1', STORED.map(({ path, size, sha256, isText }) => ({ path, size, sha256, isText }))]]),
    )
    const { skills } = await listPlatformSkills()
    expect(skills.map((s) => [s.name, s.published, s.revision, s.fileCount])).toEqual([
      [NAME, false, folderRevision(STORED), 2],
      ['energy-check', true, folderRevision(STORED), 0],
    ])
  })
})

describe('createPlatformSkill', () => {
  it('writes a DRAFT OFFER whose SKILL.md is built from the fields, with its revision and an audit row', async () => {
    const { skill } = await createPlatformSkill(
      { name: NAME, description: 'Checks fire rules.', body: 'Do it.', metadata: { agents: 'researcher' } },
      author,
    )
    expect(skill).toMatchObject({ published: false, delivery: 'offer' })
    const [values, write] = insertedFolder()
    expect(values).toMatchObject({ name: NAME, description: 'Checks fire rules.', body: 'Do it.', createdBy: 'user_1' })
    expect(parseSkillMd(skillMdWritten(write.files))).toEqual({
      frontmatter: { name: NAME, description: 'Checks fire rules.', metadata: { agents: 'researcher' } },
      body: 'Do it.',
    })
    expect(values.revision).toBe(folderRevision(write.files!))
    expect(write.audit).toEqual({
      action: 'create',
      actor: 'user_1',
      actorEmail: 'owner@example.com',
      revision: values.revision,
      delivery: 'offer',
      published: false,
    })
  })

  it('conflicts on a duplicate name, and on a new name whose stored row still carries the old one', async () => {
    vi.mocked(repository.findPlatformSkillRowByName).mockResolvedValue(makeRow())
    await expect(createPlatformSkill({ name: NAME, description: 'd', body: 'b' }, author)).rejects.toBeInstanceOf(
      ConflictError,
    )
    const [legacy, current] = Object.entries(LEGACY_PLATFORM_SKILL_NAMES)[0]!
    vi.mocked(repository.findPlatformSkillRowByName).mockImplementation(async (name) =>
      name === legacy ? makeRow({ name: legacy }) : null
    )
    await expect(createPlatformSkill({ name: current, description: 'd', body: 'b' }, author)).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(repository.insertPlatformSkillFolder).not.toHaveBeenCalled()
  })

  it('takes the name of a builtin file: the row replaces it (ADR-0206)', async () => {
    await expect(
      createPlatformSkill({ name: 'long-form-report-writer', description: 'd', body: 'b' }, author),
    ).resolves.toBeTruthy()
  })

  it('refuses a body that names a country, with the tokens', async () => {
    const refused = createPlatformSkill({ name: NAME, description: 'd', body: 'Cite the OIB guideline.' }, author)
    await expect(refused).rejects.toBeInstanceOf(SkillFolderInvalidError)
    await expect(refused).rejects.toMatchObject({ status: 422, problems: [{ path: 'SKILL.md', tokens: ['OIB'] }] })
  })

  it('lets the console make an `always` skill and refuses it through the agent door', async () => {
    await expect(
      createPlatformSkill({ name: NAME, description: 'd', body: 'b', delivery: 'always' }, author),
    ).resolves.toMatchObject({ skill: { delivery: 'always' } })
    await expect(
      createPlatformSkill({ name: NAME, description: 'd', body: 'b', delivery: 'always' }, author, AGENT),
    ).rejects.toBeInstanceOf(ForbiddenError)
  })
})

describe('updatePlatformSkill', () => {
  it('publishes without rewriting the folder, and audits it as a publish', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    const { skill } = await updatePlatformSkill('ps-1', { published: true }, author)
    expect(skill.published).toBe(true)
    const [, values, write] = updatedFolder()
    expect(values).not.toHaveProperty('body')
    expect(write.files).toBeNull()
    expect(write.audit).toMatchObject({ action: 'publish', published: true, revision: makeRow().revision })
  })

  it('rewrites SKILL.md on a body edit and keeps the other files and frontmatter', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    await updatePlatformSkill('ps-1', { body: 'New instruction.' }, author)
    const [, values, write] = updatedFolder()
    expect(write.files?.map(({ path }) => path)).toEqual(['SKILL.md', 'scripts/run.mjs'])
    expect(parseSkillMd(skillMdWritten(write.files))).toMatchObject({
      frontmatter: { name: NAME, license: 'MIT' },
      body: 'New instruction.',
    })
    expect(values).toMatchObject({ body: 'New instruction.', revision: folderRevision(write.files!) })
  })

  it('passes the revision the caller read for the write to compare', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    await updatePlatformSkill('ps-1', { description: 'Other.', revision: 'rev-read' }, author)
    expect(updatedFolder()[2].expectedRevision).toBe('rev-read')
  })

  it('renames a draft, checking the name against other rows and dropping the activations of the old name', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    await updatePlatformSkill('ps-1', { name: 'smoke-check' }, author)
    const [, values, write] = updatedFolder()
    expect(values.name).toBe('smoke-check')
    expect(write.dropActivationsOf).toBe(NAME)

    vi.clearAllMocks()
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    vi.mocked(repository.listPlatformSkillFiles).mockResolvedValue(STORED)
    vi.mocked(repository.findPlatformSkillRowByName).mockResolvedValue(makeRow({ id: 'ps-9' }))
    await expect(updatePlatformSkill('ps-1', { name: 'taken' }, author)).rejects.toBeInstanceOf(ConflictError)
    expect(repository.updatePlatformSkillFolder).not.toHaveBeenCalled()
  })

  it('refuses to rename a published skill', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow({ published: true }))
    await expect(updatePlatformSkill('ps-1', { name: 'smoke-check' }, author)).rejects.toBeInstanceOf(ConflictError)
  })

  it('refuses `always` through the agent door, not from the console', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    await expect(updatePlatformSkill('ps-1', { delivery: 'always' }, author, AGENT)).rejects.toBeInstanceOf(ForbiddenError)
    await expect(updatePlatformSkill('ps-1', { delivery: 'always' }, author)).resolves.toBeTruthy()
  })

  it('404s an unknown id', async () => {
    await expect(updatePlatformSkill('nope', { published: true }, author)).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('putPlatformSkillFiles', () => {
  const revision = folderRevision(STORED)

  it('replaces the whole folder and re-derives the columns from SKILL.md', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    await putPlatformSkillFiles(
      'ps-1',
      {
        revision,
        files: [
          { path: 'SKILL.md', text: skillMdOf(NAME, 'See [the list](references/list.md).') },
          { path: 'references/list.md', text: '- one' },
          { path: 'assets/logo.png', base64: Buffer.from([137, 80, 0]).toString('base64') },
        ],
      },
      author,
    )
    const [, values, write] = updatedFolder()
    expect(write.files?.map(({ path, isText }) => [path, isText])).toEqual([
      ['SKILL.md', true],
      ['assets/logo.png', false],
      ['references/list.md', true],
    ])
    expect(values).toMatchObject({ body: 'See [the list](references/list.md).', revision: folderRevision(write.files!) })
    expect(write).toMatchObject({ expectedRevision: revision, audit: { action: 'files' } })
  })

  it('409s a write against another revision', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    await expect(
      putPlatformSkillFiles('ps-1', { revision: 'stale', files: [{ path: 'SKILL.md', text: skillMdOf() }] }, author),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('answers every problem of the folder at once', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    const refused = putPlatformSkillFiles(
      'ps-1',
      { revision, files: [{ path: 'SKILL.md', text: skillMdOf() }, { path: 'notes.md', text: 'x' }, { path: 'references/x.md', text: 'x' }] },
      author,
    )
    await expect(refused).rejects.toMatchObject({
      status: 422,
      problems: [{ path: 'notes.md' }, { path: 'references/x.md' }],
    })
  })

  it('lets the agent door edit a published skill but not its scripts', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow({ published: true }))
    const keep = { path: 'scripts/run.mjs', text: 'export default 1' }
    await expect(
      putPlatformSkillFiles('ps-1', { revision, files: [{ path: 'SKILL.md', text: skillMdOf(NAME, 'Edited.') }, keep] }, author, AGENT),
    ).resolves.toBeTruthy()
    await expect(
      putPlatformSkillFiles(
        'ps-1',
        { revision, files: [{ path: 'SKILL.md', text: skillMdOf() }, { path: 'scripts/run.mjs', text: 'export default 2' }] },
        author,
        AGENT,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError)
    await expect(
      putPlatformSkillFiles('ps-1', { revision, files: [{ path: 'SKILL.md', text: skillMdOf() }] }, author),
    ).resolves.toBeTruthy()
  })
})

describe('import and export', () => {
  function zipOf(name: string, extra: Record<string, string> = {}): string {
    const files = Object.fromEntries(
      Object.entries({ 'SKILL.md': skillMdOf(name), ...extra }).map(([path, text]) => [`${name}/${path}`, encoder.encode(text)]),
    )
    return Buffer.from(zipSync(files)).toString('base64')
  }

  it('imports a new skill as an unpublished offer', async () => {
    const { skill } = await importPlatformSkill({ zipBase64: zipOf('smoke-check') }, author)
    expect(skill).toMatchObject({ name: 'smoke-check', published: false, delivery: 'offer' })
    expect(insertedFolder()[1].audit).toMatchObject({ action: 'import' })
  })

  it('replaces the files of an existing name only when asked, keeping published and delivery', async () => {
    vi.mocked(repository.findPlatformSkillRowByName).mockResolvedValue(makeRow({ published: true, delivery: 'always' }))
    await expect(importPlatformSkill({ zipBase64: zipOf(NAME) }, author)).rejects.toBeInstanceOf(ConflictError)
    await importPlatformSkill({ zipBase64: zipOf(NAME), replace: true }, author)
    const [, values, write] = updatedFolder()
    expect(values).not.toHaveProperty('published')
    expect(write.audit).toMatchObject({ action: 'import', published: true, delivery: 'always' })
  })

  it('exports the folder as a zip named after the skill', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    const { fileName, zip } = await exportPlatformSkill('ps-1')
    expect(fileName).toBe(`${NAME}.zip`)
    expect(Object.keys(unzipSync(zip)).sort()).toEqual([`${NAME}/SKILL.md`, `${NAME}/scripts/run.mjs`])
  })

  it('reads one skill with text files as text and binary files as base64', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    vi.mocked(repository.listPlatformSkillFiles).mockResolvedValue([...STORED, stored('assets/a.bin', new Uint8Array([0, 1]))])
    const { skill } = await getPlatformSkill('ps-1')
    expect(skill.files.map(({ path, text, base64 }) => [path, text !== undefined, base64])).toEqual([
      ['SKILL.md', true, undefined],
      ['scripts/run.mjs', true, undefined],
      ['assets/a.bin', false, 'AAE='],
    ])
  })
})

describe('readPublishedSkillFiles: what the agent fetches by id and revision', () => {
  it('serves a published skill at its current revision', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow({ published: true }))
    const answer = await readPublishedSkillFiles('ps-1', makeRow().revision)
    expect(answer).toEqual({
      skill_id: 'ps-1',
      revision: makeRow().revision,
      files: [
        { path: 'SKILL.md', base64: Buffer.from(skillMdOf()).toString('base64') },
        { path: 'scripts/run.mjs', base64: Buffer.from('export default 1').toString('base64') },
      ],
    })
  })

  it('409s another revision and 404s a draft or an unknown id', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow({ published: true }))
    await expect(readPublishedSkillFiles('ps-1', 'other')).rejects.toBeInstanceOf(ConflictError)
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow({ published: false }))
    await expect(readPublishedSkillFiles('ps-1', makeRow().revision)).rejects.toBeInstanceOf(NotFoundError)
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(null)
    await expect(readPublishedSkillFiles('ps-1', makeRow().revision)).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('deletePlatformSkill', () => {
  it('withdraws the skill with an audit row and 404s an unknown id', async () => {
    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(makeRow())
    vi.mocked(repository.deletePlatformSkillRow).mockResolvedValue(true)
    await expect(deletePlatformSkill('ps-1', author)).resolves.toEqual({ deleted: true })
    expect(repository.deletePlatformSkillRow).toHaveBeenCalledWith('ps-1', expect.objectContaining({ action: 'delete', actor: 'user_1' }))

    vi.mocked(repository.findPlatformSkillRow).mockResolvedValue(null)
    await expect(deletePlatformSkill('ps-1', author)).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('platform skill categories', () => {
  it('lists the platform categories with their scope', async () => {
    vi.mocked(categoryRepository.listPlatformSkillCategories).mockResolvedValue([
      makeCategory(),
    ])
    const { categories } = await listPlatformSkillCategories()
    expect(categories).toEqual([
      {
        id: 'cat-1',
        name: 'Recherche',
        description: null,
        slug: 'research',
        sortOrder: 0,
        scope: 'platform',
      },
    ])
  })

  it('creates on a free name and refuses a taken one', async () => {
    vi.mocked(categoryRepository.findPlatformSkillCategoryByName).mockResolvedValue(null)
    vi.mocked(categoryRepository.insertCategory).mockImplementation(async (values) => ({
      ...makeCategory(),
      ...values,
    }))
    const { category } = await createPlatformSkillCategory({ name: 'BIM' }, author)
    expect(category).toMatchObject({ name: 'BIM', scope: 'platform' })

    vi.mocked(categoryRepository.findPlatformSkillCategoryByName).mockResolvedValue(
      makeCategory({ name: 'BIM' })
    )
    await expect(createPlatformSkillCategory({ name: 'BIM' }, author)).rejects.toBeInstanceOf(
      ConflictError
    )
  })

  it('renames and removes, 404ing unknown ids', async () => {
    vi.mocked(categoryRepository.findPlatformSkillCategoryByName).mockResolvedValue(null)
    vi.mocked(categoryRepository.findPlatformSkillCategory).mockResolvedValue(
      makeCategory({ id: 'cat-9', name: 'Alt' })
    )
    vi.mocked(categoryRepository.updateCategory).mockImplementation(async (_id, patch) => ({
      ...makeCategory({ id: 'cat-9', name: 'Alt' }),
      ...patch,
      description: patch.description ?? null,
    }))
    const renamed = await updatePlatformSkillCategory('cat-9', { name: 'Neu' })
    expect(renamed.category.name).toBe('Neu')

    vi.mocked(categoryRepository.findPlatformSkillCategory).mockResolvedValue(null)
    await expect(updatePlatformSkillCategory('cat-x', { name: 'Neu' })).rejects.toBeInstanceOf(
      NotFoundError
    )
    vi.mocked(categoryRepository.findPlatformSkillCategory).mockResolvedValue(
      makeCategory({ id: 'cat-9', name: 'Neu' })
    )
    vi.mocked(categoryRepository.deleteCategory).mockResolvedValue(true)
    await expect(deletePlatformSkillCategory('cat-9')).resolves.toEqual({ deleted: true })
  })

  it('assigns catalogue rows to platform categories only', async () => {
    vi.mocked(categoryRepository.findPlatformSkillCategory).mockResolvedValue(
      makeCategory({ id: 'cat-1' })
    )
        const { skill } = await createPlatformSkill(
      {
        name: NAME,
        description: 'd',
        body: 'b',
        categoryId: 'cat-1',
      },
      author
    )
    expect(skill.categoryId).toBe('cat-1')

    vi.mocked(categoryRepository.findPlatformSkillCategory).mockResolvedValue(null)
    await expect(
      createPlatformSkill({ name: 'x', description: 'd', body: 'b', categoryId: 'cat-x' }, author)
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it('refuses a create past the list limit', async () => {
    vi.mocked(categoryRepository.findPlatformSkillCategoryByName).mockResolvedValue(null)
    vi.mocked(categoryRepository.listPlatformSkillCategories).mockResolvedValue(
      Array.from({ length: 101 }, (_, index) =>
        makeCategory({ id: `cat-${index}`, name: `Kat ${index}` })
      )
    )
    vi.mocked(categoryRepository.insertCategory).mockImplementation(async (values) => ({
      ...makeCategory(),
      ...values,
    }))
    await expect(createPlatformSkillCategory({ name: 'Eine zu viel' }, author)).rejects.toBeInstanceOf(
      ConflictError
    )
    expect(categoryRepository.insertCategory).not.toHaveBeenCalled()
  })
})
