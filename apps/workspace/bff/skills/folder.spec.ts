/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { packedByAMac } from '@/test-utils/zip-raw-names'
import {
  MAX_SKILL_FILE_BYTES,
  SKILL_MD,
  SkillFolderInvalidError,
  folderFromZip,
  folderRevision,
  folderToZip,
  parseSkillMd,
  serialiseSkillMd,
  sha256Hex,
  textFile,
  validateSkillFolder,
  type SkillFolder,
  type SkillFolderProblem,
  type SkillHolderKind,
} from './folder'
import { countryHits } from './country-check'

const NAME = 'site-report'

function skillMd(extra = '', body = '# Site report\n\nWrite the report.'): string {
  return `---\nname: ${NAME}\ndescription: Writes a site report.\n${extra}---\n\n${body}\n`
}

function folder(...files: [string, string | Uint8Array][]): SkillFolder {
  return {
    name: NAME,
    files: files.map(([path, content]) =>
      typeof content === 'string' ? textFile(path, content) : { path, bytes: content },
    ),
  }
}

function problemsOf(input: SkillFolder, holder: SkillHolderKind = 'platform'): SkillFolderProblem[] {
  try {
    validateSkillFolder(input, { holder })
  } catch (error) {
    if (error instanceof SkillFolderInvalidError) return error.problems
    throw error
  }
  return []
}

describe('SKILL.md', () => {
  it('reads the standard frontmatter and the body', () => {
    const parsed = parseSkillMd(
      skillMd('license: MIT\ncompatibility: Needs execute.\nmetadata:\n  agents: researcher\n  hidden: true\nallowed-tools: read_file execute\n'),
    )
    expect(parsed).toEqual({
      frontmatter: {
        name: NAME,
        description: 'Writes a site report.',
        license: 'MIT',
        compatibility: 'Needs execute.',
        metadata: { agents: 'researcher', hidden: 'true' },
        allowedTools: 'read_file execute',
      },
      body: '# Site report\n\nWrite the report.',
    })
  })

  it('refuses a key the standard does not name', () => {
    expect(parseSkillMd(skillMd('version: 2\n'))).toEqual({
      problems: [expect.stringContaining('Unknown frontmatter key(s): version')],
    })
  })

  it('refuses a name outside lowercase-hyphen and a description over 1024 characters', () => {
    const result = parseSkillMd(`---\nname: Site_Report\ndescription: ${'x'.repeat(1025)}\n---\n\nBody\n`)
    expect('problems' in result && result.problems).toEqual([
      expect.stringContaining('lowercase'),
      expect.stringContaining('1024'),
    ])
  })

  it('round-trips through the serialiser, quoting what YAML would read as another type', () => {
    const frontmatter = { name: NAME, description: 'Writes: a "report".', metadata: { hidden: 'true', agents: 'researcher' } }
    const text = serialiseSkillMd(frontmatter, '# Body\n')
    expect(parseSkillMd(text)).toEqual({ frontmatter, body: '# Body' })
  })

  it('reads the SKILL.md migration 0277 writes from a row, JSON as YAML', () => {
    const migrated = `---\nname: "${NAME}"\ndescription: "Line one\\nline \\"two\\""\nmetadata: {"catalog": "curated"}\n---\n\nBody\n`
    expect(parseSkillMd(migrated)).toEqual({
      frontmatter: { name: NAME, description: 'Line one\nline "two"', metadata: { catalog: 'curated' } },
      body: 'Body',
    })
  })
})

describe('the folder validator', () => {
  it('accepts the standard layout and derives name, description, body and revision', () => {
    const valid = validateSkillFolder(
      folder(
        [SKILL_MD, skillMd('', 'Read [the checklist](references/checklist.md).')],
        ['references/checklist.md', '- one'],
        ['scripts/run.mjs', 'export default 1'],
        ['assets/logo.png', new Uint8Array([137, 80, 78, 71, 0, 1])],
        ['LICENSE.txt', 'MIT'],
      ),
      { holder: 'platform' },
    )
    expect(valid.name).toBe(NAME)
    expect(valid.body).toBe('Read [the checklist](references/checklist.md).')
    expect(valid.files.map(({ path, isText }) => [path, isText])).toEqual([
      ['LICENSE.txt', true],
      [SKILL_MD, true],
      ['assets/logo.png', false],
      ['references/checklist.md', true],
      ['scripts/run.mjs', true],
    ])
    expect(valid.revision).toBe(folderRevision(valid.files))
  })

  it('computes the revision the way migration 0277 does: sha256 over sorted path:sha256 lines', () => {
    const files = [
      { path: 'b.md', sha256: sha256Hex('b') },
      { path: SKILL_MD, sha256: sha256Hex('a') },
    ]
    expect(folderRevision(files)).toBe(sha256Hex(`${SKILL_MD}:${sha256Hex('a')}\nb.md:${sha256Hex('b')}`))
  })

  it('gives the revision scripts/rls-test-db.sh expects from migration 0277 for the same file', () => {
    const migrated = '---\nname: "site-report"\ndescription: "Line \\"one\\"\\nline two"\nmetadata: {"agents": "researcher"}\n---\n\nBody\n'
    const valid = validateSkillFolder(folder([SKILL_MD, migrated]), { holder: 'platform' })
    expect(valid.description).toBe('Line "one"\nline two')
    expect(valid.revision).toBe('c762819d510134db9bf52b0a35df8cdcae15390288b2ee333a5e92943386902b')
  })

  it('needs SKILL.md and its name equal to the folder', () => {
    expect(problemsOf(folder(['references/a.md', 'x']))).toContainEqual({
      path: SKILL_MD,
      message: 'A skill folder needs SKILL.md.',
    })
    expect(problemsOf({ ...folder([SKILL_MD, skillMd()]), name: 'other-name' })).toEqual([
      { path: SKILL_MD, message: expect.stringContaining('must equal the folder name') },
    ])
  })

  it('refuses anything else at the top, and references deeper than one level', () => {
    const paths = problemsOf(
      folder([SKILL_MD, skillMd()], ['notes.md', 'x'], ['examples/a.mjs', 'x'], ['references/deep/a.md', 'x']),
    ).map(({ path }) => path)
    expect(paths).toEqual(expect.arrayContaining(['notes.md', 'examples/a.mjs', 'references/deep/a.md']))
  })

  it('needs every reference linked from SKILL.md, relative or by its served path', () => {
    expect(
      problemsOf(
        folder(
          [SKILL_MD, skillMd('', `See [a](./references/a.md#top) and [b](/skills/${NAME}/references/b.md).\n\n[c]: references/c.md`)],
          ['references/a.md', 'a'],
          ['references/b.md', 'b'],
          ['references/c.md', 'c'],
          ['references/d.md', 'd'],
        ),
      ),
    ).toEqual([{ path: 'references/d.md', message: expect.stringContaining('Link it from SKILL.md') }])
  })

  it.each([
    ['../escape.md', '`..`'],
    ['/etc/passwd', 'relative'],
    ['assets\\a.png', 'forward slashes'],
    ['assets//a.png', 'empty segment'],
    ['assets/a\0.png', 'NUL'],
    ['assets/café.png', 'NFC'],
  ])('refuses the path %s', (path, message) => {
    expect(problemsOf(folder([SKILL_MD, skillMd()], [path, 'x']))).toContainEqual({
      path,
      message: expect.stringContaining(message),
    })
  })

  it('refuses two paths that differ only in case', () => {
    expect(problemsOf(folder([SKILL_MD, skillMd()], ['assets/A.txt', 'x'], ['assets/a.txt', 'y']))).toEqual([
      { path: 'assets/a.txt', message: 'Differs from assets/A.txt only in case.' },
    ])
  })

  it('holds a file to 256 KiB, a skill to 2 MiB and 64 files', () => {
    const big = new Uint8Array(MAX_SKILL_FILE_BYTES + 1)
    expect(problemsOf(folder([SKILL_MD, skillMd()], ['assets/big.bin', big]))).toContainEqual({
      path: 'assets/big.bin',
      message: 'A file is at most 256 KiB.',
    })
    const nine = Array.from({ length: 9 }, (_, index): [string, Uint8Array] => [
      `assets/${index}.bin`,
      new Uint8Array(MAX_SKILL_FILE_BYTES),
    ])
    expect(problemsOf(folder([SKILL_MD, skillMd()], ...nine))).toContainEqual({ path: '', message: 'A skill is at most 2 MiB.' })
    const many = Array.from({ length: 64 }, (_, index): [string, string] => [`assets/${index}.txt`, 'x'])
    expect(problemsOf(folder([SKILL_MD, skillMd()], ...many))).toContainEqual({
      path: '',
      message: 'A skill holds at most 64 files.',
    })
  })

  it('lets only a platform skill carry scripts or binary files', () => {
    const files: [string, string | Uint8Array][] = [
      [SKILL_MD, skillMd()],
      ['scripts/run.py', 'print(1)'],
      ['assets/helper.mjs', 'export {}'],
      ['assets/types.ts', 'export {}'],
      ['assets/logo.png', new Uint8Array([0, 1, 2])],
    ]
    for (const holder of ['organization', 'project', 'user'] as const) {
      expect(problemsOf(folder(...files), holder).map(({ path }) => path).sort(), holder).toEqual([
        'assets/helper.mjs',
        'assets/logo.png',
        'assets/types.ts',
        'scripts/run.py',
      ])
    }
    expect(problemsOf(folder(...files), 'platform')).toEqual([])
  })

  it('runs the country check over every text file of a platform skill, and names the tokens', () => {
    const named = folder([SKILL_MD, skillMd('', 'Check against the OIB guideline.')], ['assets/hosts.txt', 'https://www.ris.bka.gv.at/x'])
    expect(problemsOf(named, 'platform')).toEqual([
      { path: SKILL_MD, message: expect.stringContaining('names a country'), tokens: ['OIB'] },
      { path: 'assets/hosts.txt', message: expect.stringContaining('names a country'), tokens: ['www.ris.bka.gv.at'] },
    ])
    expect(problemsOf(named, 'organization')).toEqual([])
  })
})

describe('the country check', () => {
  it('matches the way ci/checks/check_country_in_code.py does', () => {
    expect(countryHits('oibRichtlinie and Wiener Bauordnung').map(({ text }) => text)).toEqual(
      expect.arrayContaining(['oib', 'Wiener']),
    )
    expect(countryHits('a foible, nothing more')).toEqual([])
    expect(countryHits('see OIB-RL_2_2023.pdf').map(({ kind }) => kind)).toContain('corpus_file_name')
  })
})

describe('zip import and export', () => {
  const skill = folder([SKILL_MD, skillMd()], ['assets/a.txt', 'a'])

  it('round-trips a folder through a zip named after the skill', () => {
    const zip = folderToZip(skill)
    expect(Object.keys(unzipSync(zip)).sort()).toEqual([`${NAME}/${SKILL_MD}`, `${NAME}/assets/a.txt`])
    const back = folderFromZip(zip)
    expect(back.name).toBe(NAME)
    expect(validateSkillFolder(back, { holder: 'platform' }).revision).toBe(
      validateSkillFolder(skill, { holder: 'platform' }).revision,
    )
  })

  it('takes files at the root with the name from SKILL.md, and skips archive junk', () => {
    const zip = zipSync({
      [SKILL_MD]: new TextEncoder().encode(skillMd()),
      'assets/a.txt': new TextEncoder().encode('a'),
      '__MACOSX/._SKILL.md': new Uint8Array([0]),
      '.DS_Store': new Uint8Array([0]),
    })
    const back = folderFromZip(zip)
    expect(back.name).toBe(NAME)
    expect(back.files.map(({ path }) => path).sort()).toEqual([SKILL_MD, 'assets/a.txt'])
  })

  it('keeps the umlauts of a file name a Mac packed', () => {
    const zip = packedByAMac({ [`${NAME}/${SKILL_MD}`]: skillMd(), [`${NAME}/assets/Übersicht Straße.txt`]: 'a' })
    expect(folderFromZip(zip).files.map(({ path }) => path).sort()).toEqual([SKILL_MD, 'assets/Übersicht Straße.txt'])
  })

  it('refuses two top-level folders, and an unreadable zip', () => {
    const two = zipSync({ 'a/SKILL.md': new Uint8Array([1]), 'b/SKILL.md': new Uint8Array([1]) })
    expect(() => folderFromZip(two)).toThrow(SkillFolderInvalidError)
    expect(() => folderFromZip(new Uint8Array([1, 2, 3]))).toThrow(SkillFolderInvalidError)
  })

  it('refuses a zip that unpacks past the limits before unpacking it', () => {
    const many = Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`${NAME}/assets/${index}.txt`, new Uint8Array([1])]))
    expect(() => folderFromZip(zipSync(many))).toThrow('at most 64 files')
  })
})
