/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { MAX_ZIP_ENTRIES, type Admission } from '../../lib/zip-admission'
import { stampRelativePath } from '../../lib/dropped-entries'
import { EXPORT_FILES, FIRE, HANDBOOK, zipBytes, zipFile } from './page-export.fixtures'
import { mayHoldPageExport } from './archive-kind'
import { readPageExport } from './read-page-export'

const gates = vi.hoisted(() => [] as Admission[])
vi.mock('../../lib/zip-admission', async (original) => {
  const real = await original<typeof import('../../lib/zip-admission')>()
  return {
    ...real,
    admission: () => {
      const gate = real.admission()
      gates.push(gate)
      return gate
    },
  }
})

const pathsOf = (reading: Awaited<ReturnType<typeof readPageExport>>): string[] =>
  reading.kind === 'export' ? reading.entries.map(({ segments }) => segments.join('/')).sort() : []

describe('readPageExport', () => {
  it('reads an export by the ids in its names', async () => {
    const zip = zipFile('Export-1.zip', EXPORT_FILES)
    const reading = await readPageExport([zip])
    expect(pathsOf(reading)).toEqual(Object.keys(EXPORT_FILES).sort())
    expect(reading).toMatchObject({ kind: 'export', taken: new Map([[zip, [zip]]]) })
  })

  it('opens the archives a large export is divided into', async () => {
    const [first, ...rest] = Object.entries(EXPORT_FILES)
    const zip = zipFile('Export.zip', {
      'ExportBlock-55a1-Part-1.zip': zipBytes(Object.fromEntries([first as [string, string]])),
      'ExportBlock-55a1-Part-2.zip': zipBytes(Object.fromEntries(rest)),
    })
    const reading = await readPageExport([zip])
    expect(pathsOf(reading)).toEqual(Object.keys(EXPORT_FILES).sort())
    const asFiles = (reading.kind === 'export' && reading.taken.get(zip)) || []
    expect(asFiles.map(({ webkitRelativePath }) => webkitRelativePath).sort()).toEqual(Object.keys(EXPORT_FILES).map((path) => `Export/${path}`).sort())
  })

  it('leaves any other archive to the ordinary upload, also one of archives', async () => {
    const plans = zipFile('Pläne.zip', { 'EG/Grundriss.pdf': 'pdf', 'Notizen.md': '# Notizen' })
    const nested = zipFile('Abgabe.zip', { 'Pläne-Part-1.zip': zipBytes({ 'Grundriss.pdf': 'pdf' }) })
    expect(await readPageExport([plans])).toEqual({ kind: 'none' })
    expect(await readPageExport([nested])).toEqual({ kind: 'none' })
    expect(await readPageExport([new File(['broken'], 'kaputt.zip')])).toEqual({ kind: 'none' })
  })

  it('keeps an archive somebody attached to a page as the file it is', async () => {
    const attached = `Bürohandbuch ${HANDBOOK}/Pläne-Part-1.zip`
    const reading = await readPageExport([zipFile('Export.zip', { ...EXPORT_FILES, [attached]: zipBytes({ 'Grundriss.pdf': 'pdf' }) })])
    expect(pathsOf(reading)).toContain(attached)
  })

  it.each([
    ['HTML', 'html'],
    ['PDF', 'pdf'],
  ])('names the format of an export made as %s', async (format, extension) => {
    const zip = zipFile('Export.zip', { [`Handbuch ${HANDBOOK}.${extension}`]: 'x' })
    expect(await readPageExport([zip])).toEqual({ kind: 'otherFormat', format, taken: new Map([[zip, [zip]]]) })
  })

  it('takes an export the computer already unpacked, and nothing else of the drop', async () => {
    const page = stampRelativePath(new File(['# A'], `A ${HANDBOOK}.md`), `Export/A ${HANDBOOK}.md`)
    const picture = stampRelativePath(new File(['x'], 'Untitled.png'), `Export/A ${HANDBOOK}/Untitled.png`)
    const loose = new File(['# B'], `B ${FIRE}.md`)
    const plan = new File(['x'], 'Plan.pdf')
    const reading = await readPageExport([page, picture, loose, plan])
    expect(reading.kind === 'export' && new Set(reading.taken.keys())).toEqual(new Set([page, picture, loose]))
  })

  it('refuses more files than a ZIP may hold, counted over every part', async () => {
    const half = (part: number) => zipBytes(Object.fromEntries(Array.from({ length: MAX_ZIP_ENTRIES / 2 }, (_, at) => [`Teil ${part}/${at}.txt`, 'x'])))
    const zip = zipFile('Export.zip', { 'ExportBlock-1-Part-1.zip': half(1), 'ExportBlock-1-Part-2.zip': half(2) })
    expect(await readPageExport([zip])).toEqual({ kind: 'refused', reason: 'tooManyFiles' })
  })

  it('counts the bytes of the files, not of the parts they came in as well', async () => {
    const size = (files: Readonly<Record<string, string>>) => Object.values(files).reduce((sum, held) => sum + new TextEncoder().encode(held).length, 0)
    await readPageExport([zipFile('Export.zip', { 'ExportBlock-1-Part-1.zip': zipBytes(EXPORT_FILES) })])
    expect(gates.at(-1)?.unpackedBytes()).toBe(size(EXPORT_FILES))
  })

  it('drops an entry that climbs out of the archive', async () => {
    const reading = await readPageExport([zipFile('Export.zip', { ...EXPORT_FILES, '../../etc/passwd.md': 'x' })])
    expect(pathsOf(reading)).toEqual(Object.keys(EXPORT_FILES).sort())
  })
})

describe('mayHoldPageExport', () => {
  it('costs an ordinary drop nothing', () => {
    expect(mayHoldPageExport([new File([], 'Plan.pdf'), new File([], 'Notizen.md')])).toBe(false)
    expect(mayHoldPageExport([new File([], 'Plan.zip')])).toBe(true)
  })
})
