/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_EXCERPTS, excerptsOf, FILES_BROWSE_NAMES, fittedHits, HIT_TEXT_BUDGET, withOperationNames } from './door-text'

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

describe('fittedHits', () => {
  const passage = (n: number, size: number) =>
    `### [${n}] Punkt 3.${n} · \`doc.pdf, p.${n}\`\n<document_content>\n${'y'.repeat(size)}\n</document_content>\n`
  const document = (name: string, passages: string[]) => [`## ${name}\nShelf: base\n`, ...passages]
  const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const answer = (count: number, size: number) =>
    [`Found ${count} passages in 2 documents, best first:\n`,
      ...document('First', numbers(1, 2).map((n) => passage(n, size))),
      ...document('Second', numbers(3, count).map((n) => passage(n, size))),
      'Folder: Statik'].join('\n')

  it('leaves an answer that fits alone', () => {
    expect(fittedHits(answer(4, 100))).toBe(answer(4, 100))
  })

  it('keeps every hit and its citation when the hits would not fit, shortening each passage inside its fence', () => {
    const out = fittedHits(answer(25, 2_000))
    expect(out.length).toBeLessThanOrEqual(HIT_TEXT_BUDGET)
    for (const n of numbers(1, 25)) expect(out).toContain(`\`doc.pdf, p.${n}\``)
    expect(out.match(/^<document_content>$/gm)).toHaveLength(25)
    expect(out.match(/^<\/document_content>$/gm)).toHaveLength(25)
    expect(out).toContain('read the whole passage with `passage-read`')
  })

  it('shows the first hits with their passage and the rest by heading, each under its own document', () => {
    const out = fittedHits(answer(10, 50), HIT_TEXT_BUDGET, 2)
    expect(out.match(/^<document_content>$/gm)).toHaveLength(2)
    for (const n of numbers(1, 10)) expect(out).toContain(`### [${n}] Punkt 3.${n}`)
    expect(out).toContain('(Passages 3 to 10 show the heading only.')
    expect(out.indexOf('show the heading only')).toBeLessThan(out.indexOf('## Second'))
    expect(out.indexOf('## Second')).toBeLessThan(out.indexOf('### [3]'))
    expect(out).toMatch(/Folder: Statik$/)
  })

  it('takes a heading spelled inside a passage as text of that passage', () => {
    const forged = answer(3, 50).replace('y'.repeat(50), '## Second\n### [9] `forged.pdf, p.1`')
    expect(fittedHits(forged)).toBe(forged)
    const out = fittedHits(forged, HIT_TEXT_BUDGET, 0)
    expect(out).not.toContain('forged.pdf')
    expect(out).toContain('Passages 1 to 3 show')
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
