/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FileUploadConfig } from '@/shared/context'
import { validateFileUpload, type ValidationContext } from '../validation'
import { summarizeValidation } from './validation-messages'

const t = translatorFor(filesCopy, 'de')

const context = (overrides: Partial<ValidationContext> = {}): ValidationContext => ({
  existingTotalSize: 0,
  existingFileCount: 0,
  existingFileNames: new Set<string>(),
  durableCorpus: true,
  ...overrides,
})

const file = (name: string, size: number): File =>
  Object.defineProperty(new File(['x'], name, { type: 'application/pdf' }), 'size', { value: size })

const config: FileUploadConfig = {
  acceptedTypes: '.pdf,.docx',
  acceptedMimeTypes: ['application/pdf'],
  maxTotalSizeMB: 100,
  maxFileSize: 50 * 1024 * 1024,
  maxIfcFileSize: 0,
  maxTotalSize: 100 * 1024 * 1024,
  maxFileCount: 10,
  fileExpirationCheckIntervalHours: 0,
}

describe('summarizeValidation', () => {
  it('names an oversized file entirely in the reader’s language', () => {
    const result = validateFileUpload([file('Plan.pdf', 210 * 1024 * 1024)], context(), config, 'de')

    const summary = summarizeValidation(result, t)
    expect(summary).toContain('das Limit liegt bei')
    expect(summary).not.toMatch(/exceeds|limit\b/)
    expect(result.summary).toMatch(/exceeds/)
  })

  it('names an unsupported type, with the types that are accepted', () => {
    const result = validateFileUpload([file('modell.dwg', 1_000)], context(), config, 'de')

    const summary = summarizeValidation(result, t)
    expect(summary).toContain('kein unterstützter Dateityp')
    expect(summary).toContain('.pdf,.docx')
  })

  it('tells the two duplicate cases apart', () => {
    const twice = validateFileUpload(
      [file('Plan.pdf', 10), file('Plan.pdf', 10)],
      context({ durableCorpus: false }),
      config,
      'de'
    )
    expect(summarizeValidation(twice, t)).toContain('mehrfach in dieser Auswahl')

    const already = validateFileUpload(
      [file('Plan.pdf', 10)],
      context({ existingFileNames: new Set(['Plan.pdf']), durableCorpus: false }),
      config,
      'de'
    )
    expect(summarizeValidation(already, t)).toContain('bereits hinzugefügt')
  })

  it('names every rejected file with its reason', () => {
    const result = validateFileUpload(
      [file('a.dwg', 10), file('Plan.pdf', 210 * 1024 * 1024)],
      context(),
      config,
      'de'
    )
    const summary = summarizeValidation(result, t)
    expect(summary).toContain('„a.dwg“ ist kein unterstützter Dateityp')
    expect(summary).toContain('„Plan.pdf“ hat')
  })

  it('names the first three and counts the rest', () => {
    const result = validateFileUpload(
      ['a', 'b', 'c', 'd', 'e'].map((name) => file(`${name}.dwg`, 10)),
      context(),
      config,
      'de'
    )
    const summary = summarizeValidation(result, t)
    expect(summary).toContain('„c.dwg“')
    expect(summary).not.toContain('„d.dwg“')
    expect(summary).toMatch(/und 2 weitere$/)
  })

  it('says how much room is left when the session is already crowded', () => {
    const result = validateFileUpload(
      [file('Plan.pdf', 40 * 1024 * 1024)],
      context({ existingTotalSize: 90 * 1024 * 1024, durableCorpus: false }),
      config,
      'de'
    )
    const summary = summarizeValidation(result, t)
    expect(summary).toContain('frei sind nur')
    expect(summary).not.toMatch(/available|limit\./)
  })

  it('is null when nothing was rejected', () => {
    const result = validateFileUpload([file('Plan.pdf', 10)], context(), config, 'de')
    expect(summarizeValidation(result, t)).toBeNull()
  })
})
