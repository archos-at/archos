/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_EXCERPTS, excerptsOf, FILES_BROWSE_NAMES, fittedHits, HIT_TEXT_BUDGET, withOperationNames, withRankedOrderNote } from './door-text'

const NAMES = {
  knowledge_search: 'knowledge-search',
  read_passage: 'passage-read',
  grep: { operation: 'files-browse', discriminator: 'how', value: 'grep', positional: 'pattern' },
  look: 'document-look',
  law_lookup: 'law-lookup',
}

describe('withOperationNames', () => {
  it('spells a call the way call-operation takes it', () => {
    expect(
      withOperationNames('Open another match with `read_passage(document=…, page=…)`.', NAMES)
    ).toBe('Open another match with `passage-read` with input {document=…, page=…}.')
  })

  it('spells a call of a value with the value that picks it', () => {
    expect(withOperationNames('Narrow it with `grep("Sprinkler", path="/project/")`.', NAMES)).toBe(
      'Narrow it with `files-browse` with input {how: "grep", pattern: "Sprinkler", path="/project/"}.'
    )
    expect(withOperationNames('Use `grep` for the wording.', NAMES)).toBe('Use `files-browse` (`how: "grep"`) for the wording.')
  })

  it('spells a file listing as the files-browse value its arguments pick', () => {
    expect(withOperationNames('Open one with `list_files(folder="Einreichung", view="tree")`.', FILES_BROWSE_NAMES)).toBe(
      'Open one with `files-browse` with input {how: "tree", path="Einreichung"}.'
    )
    expect(withOperationNames('Call `list_files(revisions_of=…, compare_to=…)`.', FILES_BROWSE_NAMES)).toBe(
      'Call `files-browse` with input {how: "revisions", path=…, compare_to=…}.'
    )
    expect(withOperationNames('The files of a folder: `list_files(folder="…", shelf=…)`.', FILES_BROWSE_NAMES)).toBe(
      'The files of a folder: `files-browse` with input {how: "list", path="…", shelf=…}.'
    )
    expect(withOperationNames('Find it with `list_files(name_contains=…)`.', FILES_BROWSE_NAMES)).toBe(
      'Find it with `files-browse` with input {how: "list", name_contains=…}.'
    )
  })

  it('renames a backticked or bare tool and leaves other words alone', () => {
    expect(withOperationNames('`read_passage` shows it; knowledge_search finds it.', NAMES)).toBe(
      '`passage-read` shows it; knowledge-search finds it.'
    )
    expect(withOperationNames('Look at the page; `look` shows it. law_lookup', NAMES)).toBe(
      'Look at the page; `document-look` shows it. law-lookup'
    )
  })
})

describe('withRankedOrderNote', () => {
  it('says what the order of the hits is, after the count line', () => {
    const out = withRankedOrderNote('Found 25 relevant document(s):\n\n--- Result 1 ---')
    expect(out).toMatch(/^Found 25 passages:\n\(Ranked hits are in the search/)
    expect(out).toContain('--- Result 1 ---')
  })

  it('counts documents, not passages, for a search grouped by document', () => {
    const out = withRankedOrderNote('Found 7 relevant document(s):\n\n--- Result 1 ---', true)
    expect(out).toMatch(/^Found 7 documents:\n/)
    expect(out).not.toContain('configured limit')
  })
})

describe('fittedHits', () => {
  const hit = (n: number, size: number) =>
    `--- Result ${n} ---\nSource: Doc ${n}\nCitation: doc-${n}.pdf, p.${n}\nPage: ${n}\n\n${'x'.repeat(size)}\n\n`
  const answer = (count: number, size: number) =>
    `Found ${count} passages:\n\n${Array.from({ length: count }, (_, i) => hit(i + 1, size)).join('')}`

  it('leaves an answer that fits alone', () => {
    const text = answer(3, 100)
    expect(fittedHits(text)).toBe(text)
  })

  it('keeps every hit and its citation when the hits would not fit, shortening each passage instead', () => {
    const out = fittedHits(answer(25, 2_000))
    expect(out.length).toBeLessThanOrEqual(HIT_TEXT_BUDGET)
    for (let n = 1; n <= 25; n++) expect(out).toContain(`Citation: doc-${n}.pdf, p.${n}`)
    expect(out).toContain('read the whole passage with `passage-read`')
  })

  it('stays within budget when a hit’s metadata takes most of its share', () => {
    const longMeta = (n: number) =>
      `--- Result ${n} ---\nSource: ${'S'.repeat(600)}\nCitation: doc-${n}.pdf, p.${n}\n\n${'x'.repeat(2_000)}\n\n`
    const text = `Found 50 passages:\n\n${Array.from({ length: 50 }, (_, i) => longMeta(i + 1)).join('')}`
    const out = fittedHits(text)
    expect(out.length).toBeLessThanOrEqual(HIT_TEXT_BUDGET)
    for (let n = 1; n <= 50; n++) expect(out).toContain(`Citation: doc-${n}.pdf, p.${n}`)
  })

  const fenced = (n: number, size: number) =>
    `--- Result ${n} ---\nSource: Doc ${n}\nCitation: doc-${n}.pdf, p.${n}\n\n<document_content>\n${'y'.repeat(size)}\n</document_content>\n\n`
  const fencedAnswer = (count: number, size: number) =>
    `Found ${count} passages:\n\n${Array.from({ length: count }, (_, i) => fenced(i + 1, size)).join('')}## Trace-Lanes\n{}\n\nFolder: Statik`

  it('shows the first hits with their passage and the rest by header, keeping what follows the last hit', () => {
    const out = fittedHits(fencedAnswer(10, 50), HIT_TEXT_BUDGET, 3)
    expect(out.match(/<document_content>/g)).toHaveLength(3)
    for (let n = 1; n <= 10; n++) expect(out).toContain(`Citation: doc-${n}.pdf, p.${n}`)
    expect(out).toContain('Hits 4 to 10 show their header only')
    expect(out).toMatch(/Folder: Statik$/)
  })

  it('cuts a passage inside its fence, so the fence still closes', () => {
    const out = fittedHits(fencedAnswer(4, 20_000), 10_000, 4)
    expect(out.length).toBeLessThanOrEqual(10_000)
    expect(out.match(/<document_content>/g)).toHaveLength(4)
    expect(out.match(/<\/document_content>/g)).toHaveLength(4)
    expect(out).toContain('read the whole passage with `passage-read`')
  })
})

describe('excerptsOf', () => {
  it('takes a whole number between 0 and 50, and the default otherwise', () => {
    expect(excerptsOf(undefined)).toBe(DEFAULT_EXCERPTS)
    expect(excerptsOf('12')).toBe(12)
    expect(excerptsOf(500)).toBe(50)
    expect(excerptsOf(-1)).toBe(0)
    expect(excerptsOf(2.5)).toBe(DEFAULT_EXCERPTS)
  })
})
