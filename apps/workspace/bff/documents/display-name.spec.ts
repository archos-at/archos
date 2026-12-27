/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { MAX_DOCUMENT_NAME_LENGTH, composeDocumentName, documentDisplayName, documentTitle, readsAsFileName, splitDocumentName, storedUnder, validateDocumentName } from './display-name'

describe('documentDisplayName', () => {
  it('shows the rename when there is one', () => {
    expect(documentDisplayName({ filename: 'plan.pdf', displayName: 'Einreichplan.pdf' })).toBe(
      'Einreichplan.pdf'
    )
  })

  it('falls back to the file name when there is none', () => {
    expect(documentDisplayName({ filename: 'plan.pdf', displayName: null })).toBe('plan.pdf')
    expect(documentDisplayName({ filename: 'plan.pdf' })).toBe('plan.pdf')
  })

  it('names the copy of a model after the model, and after a rename as somebody wrote it', () => {
    const copy = { filename: 'Haus v2.9 2.ifc', modelCopy: { name: 'Haus v2.9' } }
    expect(documentDisplayName(copy)).toBe('Haus v2.9')
    expect(documentDisplayName({ ...copy, displayName: 'Einreichung.ifc' })).toBe('Einreichung.ifc')
  })

  it('treats a blank rename as no rename', () => {
    expect(documentDisplayName({ filename: 'plan.pdf', displayName: '   ' })).toBe('plan.pdf')
    expect(documentDisplayName({ filename: 'plan.pdf', displayName: '' })).toBe('plan.pdf')
  })
})

describe('splitDocumentName', () => {
  it('keeps only the LAST dot as the extension', () => {
    expect(splitDocumentName('plan.v2.final.pdf')).toEqual({
      stem: 'plan.v2.final',
      extension: '.pdf',
    })
  })
})

describe('storedUnder', () => {
  it('keeps a title as typed and stores its file without what a path would read', () => {
    expect(storedUnder('Details 1/50.md')).toEqual({ filename: 'Details 1-50.md', displayName: 'Details 1/50.md' })
    expect(storedUnder('EG\\OG.md')).toEqual({ filename: 'EG-OG.md', displayName: 'EG\\OG.md' })
    expect(storedUnder('Einreichplan.pdf')).toEqual({ filename: 'Einreichplan.pdf', displayName: null })
  })
})

describe('validateDocumentName', () => {
  it('lets a title hold a slash and a file none, and neither a line break', () => {
    expect(validateDocumentName('Details 1/50.md', { isTitle: true })).toEqual({ ok: true, value: 'Details 1/50.md' })
    expect(validateDocumentName('Details 1/50.md')).toEqual({ ok: false, reason: 'invalidCharacters' })
    expect(validateDocumentName('Details\n1/50.md', { isTitle: true })).toEqual({ ok: false, reason: 'invalidCharacters' })
  })


  it('accepts an ordinary name and trims it', () => {
    expect(validateDocumentName('  Einreichplan EG.pdf  ')).toEqual({
      ok: true,
      value: 'Einreichplan EG.pdf',
    })
  })

  it('refuses an empty or whitespace-only name', () => {
    expect(validateDocumentName('')).toEqual({ ok: false, reason: 'empty' })
    expect(validateDocumentName('   ')).toEqual({ ok: false, reason: 'empty' })
  })

  it('refuses a name past the length bound', () => {
    expect(validateDocumentName('a'.repeat(MAX_DOCUMENT_NAME_LENGTH))).toEqual({
      ok: true,
      value: 'a'.repeat(MAX_DOCUMENT_NAME_LENGTH),
    })
    expect(validateDocumentName('a'.repeat(MAX_DOCUMENT_NAME_LENGTH + 1))).toEqual({
      ok: false,
      reason: 'tooLong',
    })
  })

  it('refuses path separators and control characters', () => {
    expect(validateDocumentName('plans/EG.pdf')).toEqual({ ok: false, reason: 'invalidCharacters' })
    expect(validateDocumentName('plans\\EG.pdf')).toEqual({ ok: false, reason: 'invalidCharacters' })
    expect(validateDocumentName('Einreichplan\nEG.pdf')).toEqual({
      ok: false,
      reason: 'invalidCharacters',
    })
  })

  it('accepts the umlauts and dashes an Austrian file name actually has', () => {
    expect(validateDocumentName('Grundriss OG1 – Gebäude Süd.pdf')).toEqual({
      ok: true,
      value: 'Grundriss OG1 – Gebäude Süd.pdf',
    })
  })
})

describe('composeDocumentName', () => {
  it('puts the original extension back on the edited stem', () => {
    expect(composeDocumentName('Einreichplan', 'plan.pdf')).toBe('Einreichplan.pdf')
  })

  it('does not double an extension the typist re-typed', () => {
    expect(composeDocumentName('Einreichplan.pdf', 'plan.pdf')).toBe('Einreichplan.pdf')
    expect(composeDocumentName('Einreichplan.PDF', 'plan.pdf')).toBe('Einreichplan.PDF')
  })

  it('keeps a model a model', () => {
    expect(composeDocumentName('Haus A – Bestand', 'Haus-A_v3.ifc')).toBe('Haus A – Bestand.ifc')
  })
})

describe('documentTitle', () => {
  it('calls a page what its title says, renamed or not', () => {
    expect(documentTitle({ filename: 'Dachsanierung 2.5.md' })).toBe('Dachsanierung 2.5')
    expect(documentTitle({ filename: 'seite.md', displayName: 'Jour fixe.markdown' })).toBe('Jour fixe')
  })

  it('leaves every other ending, and a name that is only an ending', () => {
    expect(documentTitle({ filename: 'Grundriss EG.pdf' })).toBe('Grundriss EG.pdf')
    expect(documentTitle({ filename: '.md' })).toBe('.md')
  })
})

describe('readsAsFileName', () => {
  it.each([['Grundriss EG.pdf', true], ['Haus A.ifc', true], ['Dachsanierung', false], ['Dach 2.5', false], ['Besprechung 4. März', false]])('%s → %s', (title, expected) => {
    expect(readsAsFileName(title)).toBe(expected)
  })
})
