import type { PageView } from '@/lib/pages/page-wire'
import { MAX_PAGE_CHARACTERS } from '@/lib/pages/page-wire'
import { UPLOAD_CONCURRENCY, runWithConcurrency } from '../../lib/upload-queue'
import { isPicture, pictureSource } from '../../pages/lib/page-upload'
import { destinationsOf, pageOnTheWeb, readsAsFilePath, type Destination, type FindDestination } from './export-destinations'
import type { ExportedFile, ExportedPage } from './page-export'
import { pathOf, withAncestors, type PageImportPlan } from './page-import-plan'
import type { PageTarget } from './page-target'
import { pageText } from './page-text'

export interface NewPage {
  readonly title: string
  readonly folderId: string | null
  readonly parentId?: string
  readonly markdown?: string
  readonly released: boolean
}

export interface PageImportRequests {
  ensureFolders: (paths: readonly string[]) => Promise<Record<string, string>>
  upload: (file: File, to: { folderId: string | null; originPath: string; released: boolean }) => Promise<string>
  makePage: (page: NewPage) => Promise<PageView>
  fillPage: (page: PageView, markdown: string) => Promise<void>
  refusalOf: (error: unknown) => { screened: boolean; endsImport: boolean }
}

export type LeftOutReason = 'screened' | 'refused' | 'failed' | 'text' | 'missing' | 'stopped'

export interface LeftOut {
  readonly path: string
  readonly reason: LeftOutReason
}

export interface PageImportProgress {
  readonly done: number
  readonly total: number
  readonly name: string
}

export interface PageImportResult {
  readonly pages: number
  readonly files: number
  readonly top: PageView | null
  readonly stopped: boolean
  readonly leftOut: readonly LeftOut[]
}

export interface PageImportRunInput {
  readonly plan: PageImportPlan
  readonly released: ReadonlySet<string>
  readonly targetFolderId: string | null
  readonly requests: PageImportRequests
  readonly hrefOf: (documentId: string) => string
  readonly onProgress: (progress: PageImportProgress) => void
  readonly signal: AbortSignal
}

interface WrittenText {
  readonly markdown: string
  readonly waits: boolean
  readonly missing: readonly string[]
}

class PageImportRun {
  private readonly find: FindDestination
  private readonly made = new Map<string, PageView>()
  private readonly settled = new Set<string>()
  private readonly uploaded = new Map<string, string>()
  private readonly leftOut: LeftOut[] = []
  private readonly pageByKey: ReadonlyMap<string, ExportedPage>
  private readonly fileByKey: ReadonlyMap<string, ExportedFile>
  private readonly childrenOf = new Map<string, ExportedPage[]>()
  private folderIds: Record<string, string> = {}
  private done = 0
  private ended = false

  constructor(private readonly input: PageImportRunInput) {
    const { plan } = input
    this.find = destinationsOf(plan.exported)
    this.pageByKey = new Map(plan.pages.map((page) => [page.key, page]))
    this.fileByKey = new Map(plan.files.map((file) => [file.key, file]))
    for (const page of plan.pages) if (page.parent) this.childrenOf.set(page.parent, [...(this.childrenOf.get(page.parent) ?? []), page])
  }

  async run(): Promise<PageImportResult> {
    const { plan, requests, signal } = this.input
    for (const { path } of plan.refused) this.leftOut.push({ path, reason: 'refused' })
    const folders = withAncestors([...plan.pages, ...plan.files].filter(({ key }) => !this.isScreened(key)).map(({ folder }) => folder))
    if (folders.length > 0) this.folderIds = await requests.ensureFolders(folders)
    await runWithConcurrency(plan.files, UPLOAD_CONCURRENCY, (file) => this.upload(file))
    const unfinished = await this.createPages()
    await runWithConcurrency(unfinished, UPLOAD_CONCURRENCY, (page) => this.finish(page))
    const top = plan.pages.find((page) => this.made.has(page.key))
    return {
      pages: this.made.size,
      files: this.uploaded.size,
      top: (top && this.made.get(top.key)) ?? null,
      stopped: signal.aborted,
      leftOut: this.leftOut,
    }
  }

  private isReleased(key: string): boolean {
    return this.input.released.has(key)
  }

  private isScreened(key: string): boolean {
    return this.input.plan.screened.some((name) => name.key === key) && !this.isReleased(key)
  }

  private holdsBack(key: string, path: string): boolean {
    const reason = this.isScreened(key) ? 'screened' : this.input.signal.aborted ? 'stopped' : this.ended ? 'failed' : null
    if (reason) this.leftOut.push({ path, reason })
    return reason !== null
  }

  private refused(error: unknown, path: string): void {
    const { screened, endsImport } = this.input.requests.refusalOf(error)
    this.ended = this.ended || endsImport
    this.leftOut.push({ path, reason: screened ? 'screened' : 'failed' })
  }

  private step(name: string): void {
    this.done += 1
    this.input.onProgress({ done: this.done, total: this.input.plan.files.length + this.input.plan.pages.length, name })
  }

  private folderIdOf(folder: string): string | null {
    return this.folderIds[folder] ?? this.input.targetFolderId
  }

  private async upload({ key, folder, name, file }: ExportedFile): Promise<void> {
    const path = pathOf(folder, name)
    if (!this.holdsBack(key, path)) {
      try {
        this.uploaded.set(key, await this.input.requests.upload(file, { folderId: this.folderIdOf(folder), originPath: path, released: this.isReleased(key) }))
      } catch (error) {
        this.refused(error, path)
      }
    }
    this.step(name)
  }

  private async createPages(): Promise<ExportedPage[]> {
    const levels = new Map<number, ExportedPage[]>()
    for (const page of this.input.plan.pages) levels.set(page.directory.length, [...(levels.get(page.directory.length) ?? []), page])
    const unfinished: ExportedPage[] = []
    for (const level of levels.values()) {
      const created = await runWithConcurrency(level, UPLOAD_CONCURRENCY, async (page) => ((await this.create(page)) ? null : page))
      unfinished.push(...created.flatMap((one) => (one.status === 'fulfilled' && one.value ? [one.value] : [])))
    }
    return unfinished
  }

  private parentIdOf(page: ExportedPage): string | undefined {
    for (let key = page.parent; key; key = this.pageByKey.get(key)?.parent ?? null) {
      const made = this.made.get(key)
      if (made) return made.id
    }
    return undefined
  }

  private async create(page: ExportedPage): Promise<boolean> {
    const path = pathOf(page.folder, page.title)
    if (this.holdsBack(page.key, path)) {
      this.settled.add(page.key)
      this.step(page.title)
      return true
    }
    const { markdown, waits, missing } = this.textOf(page)
    const whole = !waits && markdown.length <= MAX_PAGE_CHARACTERS
    try {
      const made = await this.input.requests.makePage({
        title: page.title,
        folderId: this.folderIdOf(page.folder),
        parentId: this.parentIdOf(page),
        released: this.isReleased(page.key),
        ...(whole && markdown !== '' ? { markdown } : {}),
      })
      this.made.set(page.key, made)
    } catch (error) {
      this.refused(error, path)
    }
    this.settled.add(page.key)
    if (this.made.has(page.key) && !whole) return false
    this.noteMissing(page, missing)
    this.step(page.title)
    return true
  }

  private async finish(page: ExportedPage): Promise<void> {
    const made = this.made.get(page.key)
    const { markdown, missing } = this.textOf(page)
    const path = pathOf(page.folder, page.title)
    try {
      if (markdown.length > MAX_PAGE_CHARACTERS) this.leftOut.push({ path, reason: 'text' })
      else if (made && markdown !== '') await this.input.requests.fillPage(made, markdown)
    } catch {
      this.leftOut.push({ path, reason: 'text' })
    }
    this.noteMissing(page, missing)
    this.step(page.title)
  }

  private noteMissing(page: ExportedPage, missing: readonly string[]): void {
    for (const name of new Set(missing)) this.leftOut.push({ path: pathOf(pathOf(page.folder, page.title), name), reason: 'missing' })
  }

  private targetOfFile(key: string): PageTarget {
    const file = this.fileByKey.get(key)
    const id = this.uploaded.get(key)
    if (!file || !id) return { kind: 'words', name: file?.name ?? '' }
    const href = this.input.hrefOf(id)
    return isPicture(file.file) ? { kind: 'picture', src: pictureSource(id), href, name: file.name } : { kind: 'file', href, name: file.name }
  }

  private textOf(page: ExportedPage): WrittenText {
    const missing: string[] = []
    let waits = false
    const targetOfPage = (other: ExportedPage): PageTarget => {
      const made = this.made.get(other.key)
      if (made) return { kind: 'page', href: this.input.hrefOf(made.id), title: other.title }
      if (!this.settled.has(other.key)) waits = true
      return other.id ? { kind: 'web', url: pageOnTheWeb(other.id) } : { kind: 'words', name: other.title }
    }
    const shown = (destination: Destination): PageTarget => {
      switch (destination.kind) {
        case 'page':
          return targetOfPage(destination.page)
        case 'file':
          return this.fileByKey.has(destination.file.key) ? this.targetOfFile(destination.file.key) : { kind: 'words', name: destination.file.name }
        case 'web':
          return destination
        case 'here':
          return { kind: 'words', name: '' }
        case 'gone':
          return { kind: 'words', name: destination.name }
      }
    }
    const wholeKey = this.input.plan.wholeFileOf.get(page.key)
    const markdown = pageText({
      page,
      children: this.childrenOf.get(page.key) ?? [],
      table: (page.parent && this.pageByKey.get(page.parent)?.table) || null,
      find: this.find,
      targetOf: (written, guessed = false) => {
        const destination = this.find(written, page.directory)
        if (destination.kind === 'gone' && (!guessed || readsAsFilePath(written))) missing.push(destination.name)
        return shown(destination)
      },
      targetOfPage,
      wholeFile: wholeKey === undefined ? null : this.targetOfFile(wholeKey),
    })
    return { markdown, waits, missing }
  }
}

export const runPageImport = (input: PageImportRunInput): Promise<PageImportResult> => new PageImportRun(input).run()
