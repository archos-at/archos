import { describe, expect, it } from 'vitest'
import { INTAKE_READING, INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import { arrivalOf, withArrivedFiles } from './arrived-files'

const files = (...statuses: ('uploading' | 'ingesting' | 'success' | 'failed' | 'held')[]) => statuses.map((status) => ({ status }))

describe('the files that have just arrived', () => {
  it('count as soon as all are uploaded, while their text is still being read', () => {
    expect(withArrivedFiles(INTAKE_WAITING, files('ingesting', 'success')).counts.unreadDocuments).toBe(2)
  })

  it('wait for the last upload, and leave out what failed or was held back', () => {
    expect(withArrivedFiles(INTAKE_WAITING, files('ingesting', 'uploading'))).toBe(INTAKE_WAITING)
    expect(withArrivedFiles(INTAKE_WAITING, files('failed', 'held'))).toBe(INTAKE_WAITING)
  })

  it('change nothing once the intake counts for itself', () => {
    expect(withArrivedFiles(INTAKE_READING, files('ingesting'))).toBe(INTAKE_READING)
  })
})

describe('arrivalOf', () => {
  it('counts what has arrived of what is coming, without what was canceled', () => {
    expect(arrivalOf([{ status: 'uploading' }, { status: 'ingesting' }, { status: 'success' }, { status: 'failed' }, { status: 'canceled' }])).toEqual({
      arrived: 2,
      total: 4,
    })
  })
})
