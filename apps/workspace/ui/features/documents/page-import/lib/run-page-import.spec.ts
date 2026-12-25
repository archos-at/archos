/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { PageView } from '@/lib/pages/page-wire'
import type { UploadScreeningPolicy } from '@/lib/upload-screening/policy'
import { EXPORT_FILES, FIRE, HANDBOOK, HOUSE, PROJECTS, SCHOOL, entriesOf } from './page-export.fixtures'
import { peopleNamedIn } from '@/lib/pages/named-people'
import { pageExportOf } from './page-export'
import { planPageImport } from './page-import-plan'
import { runPageImport, type NewPage, type PageImportProgress, type PageImportRequests } from './run-page-import'

const POLICY = { enabled: true, nameTerms: [], nameExceptions: [], contentTerms: [], detectors: [] } as unknown as UploadScreeningPolicy

interface Kept extends NewPage {
  markdown?: string
}

function office({ failing = [], onRequest = () => {} }: { failing?: string[]; onRequest?: () => void } = {}) {
  const pages = new Map<string, Kept>()
  const uploads = new Map<string, { originPath: string; folderId: string | null }>()
  const saved: string[] = []
  const fails = (name: string) => {
    onRequest()
    if (failing.includes(name)) throw new Error(name)
  }
  const requests: PageImportRequests = {
    ensureFolders: async (paths) => Object.fromEntries(paths.map((path) => [path, `folder-${path}`])),
    upload: async (file, { originPath, folderId }) => {
      fails(file.name)
      uploads.set(file.name, { originPath, folderId })
      return `file-${file.name}`
    },
    makePage: async (page) => {
      fails(page.title)
      const id = `page-${page.title}`
      pages.set(page.title, { ...page })
      return { id, title: page.title, contentHash: 'h' } as PageView
    },
    fillPage: async ({ title }, markdown) => {
      fails(`save ${title}`)
      saved.push(title)
      pages.set(title, { ...(pages.get(title) as Kept), markdown })
    },
    refusalOf: () => ({ screened: false, endsImport: false }),
  }
  return { pages, uploads, saved, requests }
}

async function importing(
  files: Readonly<Record<string, string>>,
  { policy = POLICY, released = [], signal = new AbortController().signal, ...how }: { policy?: UploadScreeningPolicy; released?: string[]; signal?: AbortSignal; failing?: string[]; onRequest?: () => void } = {}
) {
  const plan = planPageImport({ exported: await pageExportOf(entriesOf(files)), policy, targetPath: null, refusalOf: (file) => (file.name.endsWith('.exe') ? { code: 'INVALID_TYPE' } : null) })
  const kept = office(how)
  const steps: PageImportProgress[] = []
  const result = await runPageImport({
    plan,
    released: new Set(plan.screened.filter(({ path }) => released.includes(path)).map(({ key }) => key)),
    targetFolderId: 'target',
    requests: kept.requests,
    hrefOf: (id) => `/app/files?doc=${id}`,
    onProgress: (step) => steps.push(step),
    signal,
  })
  return { ...kept, plan, steps, result }
}

describe('runPageImport', () => {
  it('brings pages, their nesting, links, pictures and files over', async () => {
    const { pages, uploads, result, steps } = await importing(EXPORT_FILES)
    expect(result).toMatchObject({ pages: 5, files: 2, stopped: false, leftOut: [], top: { title: 'Bürohandbuch' } })
    expect(pages.get('Schulbau')).toMatchObject({ parentId: 'page-Projekte', folderId: 'folder-Bürohandbuch/Projekte' })
    expect(pages.get('Bürohandbuch')).toMatchObject({ folderId: 'target', parentId: undefined })
    expect(pages.get('Bürohandbuch')?.markdown).toBe(
      [
        ':::callout{tone="tip" icon="💡"}\nBitte zuerst lesen.\n:::',
        '::page[Brandschutz (Übersicht]{href="/app/files?doc=page-Brandschutz (Übersicht"}',
        '::page[Projekte]{href="/app/files?doc=page-Projekte"}',
        '![Fassade Nord](/api/documents/file-Untitled.png/file)',
        '::file[Lageplan.pdf]{href="/app/files?doc=file-Lageplan.pdf"}\n',
      ].join('\n\n')
    )
    expect(pages.get('Schulbau')?.markdown).toBe('**Status:** Offen\\\n**Fläche:** 1.200 m²\n\nDie Schule steht am Hang.\n')
    expect(pages.get('Projekte')?.markdown).toContain('| [Schulbau](/app/files?doc=page-Schulbau) | Offen | 1.200 m² |')
    expect(uploads.get('Untitled.png')).toEqual({ originPath: 'Bürohandbuch/Untitled.png', folderId: 'folder-Bürohandbuch' })
    expect(steps.at(-1)).toMatchObject({ done: 7, total: 7 })
  })

  it('writes a page once unless it names one that is made later', async () => {
    const { saved } = await importing(EXPORT_FILES)
    expect(saved.sort()).toEqual(['Brandschutz (Übersicht', 'Bürohandbuch', 'Projekte'])
  })

  it('names what failed and brings over the rest, with a page whose parent failed under the next one up', async () => {
    const { pages, result } = await importing(EXPORT_FILES, { failing: ['Projekte', 'Lageplan.pdf', 'save Bürohandbuch'] })
    expect(result.leftOut).toEqual([
      { path: 'Bürohandbuch/Lageplan.pdf', reason: 'failed' },
      { path: 'Bürohandbuch/Projekte', reason: 'failed' },
      { path: 'Bürohandbuch', reason: 'text' },
    ])
    expect(pages.get('Schulbau')?.parentId).toBe('page-Bürohandbuch')
    expect(pages.get('Brandschutz (Übersicht')?.markdown).toContain('[Schulbau](/app/files?doc=page-Schulbau)')
  })

  it('links to the page that stayed behind where it still is', async () => {
    const { pages } = await importing(EXPORT_FILES, { failing: ['Bürohandbuch'] })
    expect(pages.get('Brandschutz (Übersicht')?.markdown).toContain(`[Bürohandbuch](https://www.notion.so/${HANDBOOK})`)
  })

  it('holds back a name the office screens until somebody releases it', async () => {
    const policy = { ...POLICY, nameTerms: ['schulbau'] } as UploadScreeningPolicy
    const kept = await importing(EXPORT_FILES, { policy })
    expect(kept.pages.has('Schulbau')).toBe(false)
    expect(kept.result.leftOut).toEqual([{ path: 'Bürohandbuch/Projekte/Schulbau', reason: 'screened' }])
    const released = await importing(EXPORT_FILES, { policy, released: ['Bürohandbuch/Projekte/Schulbau'] })
    expect(released.pages.get('Schulbau')?.released).toBe(true)
    expect(released.pages.get('Wohnhaus')?.released).toBe(false)
    expect(released.result.leftOut).toEqual([])
  })

  it('stops where it is, finishes the pages it made and names the rest', async () => {
    const controller = new AbortController()
    let requests = 0
    const { pages, result } = await importing(EXPORT_FILES, { signal: controller.signal, onRequest: () => (requests += 1) === 3 && controller.abort() })
    expect(result).toMatchObject({ stopped: true, pages: 1, files: 2 })
    expect(pages.get('Bürohandbuch')?.markdown).toContain('Bitte zuerst lesen.')
    expect(result.leftOut.map(({ reason }) => reason)).toEqual(['stopped', 'stopped', 'stopped', 'stopped'])
  })

  it('keeps a person somebody mentioned as the words the export wrote', async () => {
    const { pages } = await importing({ [`A ${FIRE}.md`]: '# A\n\nDas prüft @Anna Muster bis Freitag.\n' })
    const markdown = pages.get('A')?.markdown ?? ''
    expect(markdown).toContain('@Anna Muster')
    expect(peopleNamedIn(markdown)).toEqual([])
  })

  it('names a file the export links to but does not hold, and one the office does not take', async () => {
    const { pages, result } = await importing({ [`A ${FIRE}.md`]: `# A\n\n[Statik.pdf](A%20${FIRE}/Statik.pdf)\n\n[Setup.exe](A%20${FIRE}/Setup.exe)\n`, [`A ${FIRE}/Setup.exe`]: 'x' })
    expect(result.leftOut).toEqual([
      { path: 'A/Setup.exe', reason: 'refused' },
      { path: 'A/Statik.pdf', reason: 'missing' },
    ])
    expect(pages.get('A')?.markdown).toBe('Statik.pdf\n\nSetup.exe\n')
  })

  it('names a file a property links to but the export does not hold, and no value that only looks like one', async () => {
    const { pages, result } = await importing({
      [`Projekte ${PROJECTS}.csv`]: `Name,Stand,Abgabe,Planung,Statik\nSchulbau,50%,12/2026,Huber (Statiker),Projekte%20${PROJECTS}/Schulbau%20${SCHOOL}/Statik%20EG.pdf\nWohnhaus,1/2.OG,,,\n`,
      [`Projekte ${PROJECTS}/Schulbau ${SCHOOL}.md`]: '# Schulbau\n\nStand: 50%\nAbgabe: 12/2026\nPlanung: Huber (Statiker)\n',
    })
    expect(result.leftOut).toEqual([{ path: 'Projekte/Statik EG.pdf', reason: 'missing' }])
    expect(pages.get('Schulbau')?.markdown).toBe('**Stand:** 50%\\\n**Abgabe:** 12/2026\\\n**Planung:** Huber (Statiker)\n')
  })

  it('attaches a table too large for a page and still brings its rows over', async () => {
    const rows = Array.from({ length: 1_600 }, (_, at) => `Raum ${at},${at}`).join('\n')
    const { pages, uploads } = await importing({ [`Räume ${PROJECTS}.csv`]: `Name,Fläche\n${rows}\n`, [`Räume ${PROJECTS}/Raum 7 ${HOUSE}.md`]: '# Raum 7\n\nFläche: 7\n', [`Räume ${PROJECTS}/Raum 8 ${SCHOOL}.md`]: '# Raum 8\n\nFläche: 8\n' })
    expect(pages.get('Räume')?.markdown).toBe('::file[Räume.csv]{href="/app/files?doc=file-Räume.csv"}\n')
    expect(uploads.get('Räume.csv')?.folderId).toBe('folder-Räume')
    expect(pages.get('Raum 7')).toMatchObject({ parentId: 'page-Räume', markdown: '**Fläche:** 7\n' })
  })
})
