/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_EXCERPTS, excerptsOf, FILES_BROWSE_NAMES, withOperationNames } from './door-text'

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

  it('leaves a quoted line as the document wrote it', () => {
    const text = '> Use `read_passage(document="x")` and knowledge_search.\n`read_passage` opens it.'
    expect(withOperationNames(text, NAMES)).toBe(
      '> Use `read_passage(document="x")` and knowledge_search.\n`passage-read` opens it.'
    )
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
