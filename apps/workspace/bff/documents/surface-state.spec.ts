// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { KNOWN_DOCUMENT_STATUSES, documentReadFamily, documentStatusFacts } from './document-status'
import { surfaceStateOf, surfaceStateVariant } from './surface-state'

describe('surfaceStateOf', () => {
  it.each(KNOWN_DOCUMENT_STATUSES)('%s is drawn in the colour it declares', (status) => {
    expect(surfaceStateVariant(surfaceStateOf(status))).toBe(documentStatusFacts(status)?.variant)
  })

  it('says the bytes are still arriving, not that they are being read', () => {
    expect(surfaceStateOf('uploading')).toBe('uploading')
    expect(surfaceStateOf('UPLOADING')).toBe('uploading')
    expect(surfaceStateVariant('uploading')).toBe('info')
  })

  it('names each status with one word, and a synonym of none', () => {
    expect(surfaceStateOf('completed')).toBe('citable')
    expect(surfaceStateOf('ready')).toBe('unknown')
    expect(surfaceStateOf('pending')).toBe('reading')
    expect(surfaceStateOf('processing')).toBe('reading')
    expect(surfaceStateOf('quarantined')).toBe('held')
    expect(surfaceStateOf('failed')).toBe('unreadable')
    expect(surfaceStateOf('uploaded')).toBe('stored')
    expect(surfaceStateOf('cancelled')).toBe('cancelled')
  })

  it('calls an undeclared status unknown, never citable', () => {
    expect(surfaceStateOf('quasi-ready')).toBe('unknown')
    expect(surfaceStateOf(null)).toBe('unknown')
    expect(surfaceStateOf('')).toBe('unknown')
  })

  it('reads the status alone, as the SQL that counts the families does', () => {
    expect(surfaceStateOf('failed')).toBe('unreadable')
    expect(surfaceStateVariant(surfaceStateOf('quarantined'))).toBe('warning')
  })
})

describe('documentReadFamily', () => {
  it('folds unknown and uploading into reading, as the SQL counts them', () => {
    expect(documentReadFamily('uploading')).toBe('reading')
    expect(documentReadFamily('quasi-ready')).toBe('reading')
  })
})
