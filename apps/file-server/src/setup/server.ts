import { randomBytes, timingSafeEqual } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getAsset, isSea } from 'node:sea'
import { readConfig, type SharedFolder, withFolder, withHidden, writeConfig } from '../config/config.ts'
import { languageOfBrowser } from '../config/language.ts'
import { Problem } from '../config/problem.ts'
import { DEFAULT_WORKSPACE } from '../config/product.ts'
import { connectServer, disconnectServer } from '../link/connect.ts'
import { isRunning, readStatus, type Status } from '../link/status.ts'
import { disks, foldersIn, type Place, sharedHere } from './disks.ts'
import { type Inside, lookInside } from './inside.ts'
import { chosenNames, namesToHide } from './names-to-hide.ts'
import { soundsPrivate } from './private-names.ts'
import { type NamesBelow, namesBelow, together } from './repeated-names.ts'
import { accountPage, browsePage, codePage, disconnectedPage, disconnectPage, type Doing, doing, donePage, foldersPage, hiddenPage, type Look, managePage, matchingPage, type NamesToHide, namesPart, type OfferedFolder, plainPage, problemPage, type Service } from './views.ts'
import { wordsIn } from './words.ts'

const LONGEST_FORM = 65_536
const LEFT_ALONE_MS = 60 * 60_000
const REPORT_IN_MS = 45_000
const LAST_PAGE_MS = 300
const NOTHING = { folders: [], hidden: [], connection: null }

export interface Account {
  name: string
  password: string
}

export interface Keeper {
  install(account?: Account): Promise<{ wholeMachine: boolean }>
  apply(): Promise<void>
}

export interface SetupOptions {
  dataFolder: string
  keeper: Keeper
  code?: string
  workspace?: string
  platform?: NodeJS.Platform
  openAddress?: (address: string) => void
  problem?: Problem
  shares?: () => Promise<Place[]>
}

export interface Setup {
  address: string
  entered(): boolean
  finished: Promise<void>
  close(): Promise<void>
}

/** A page for the person in front of this computer, for nobody else: only this computer, only the browser that came first with the address, only from itself. */
export async function openSetup(options: SetupOptions): Promise<Setup> {
  const session = new Session(options)
  const server = http.createServer((request, response) => void session.handle(request, response).catch(() => response.destroy()))
  await new Promise<void>((listening, failed) => server.once('error', failed).listen(0, '127.0.0.1', listening))
  session.host = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const close = async (): Promise<void> => {
    session.end()
    const closed = new Promise<void>((done) => server.close(() => done()))
    server.closeAllConnections()
    await closed
  }
  return { address: `http://${session.host}${session.entrance}`, entered: () => session.entered, finished: session.finished, close }
}

interface Fields {
  get(name: string): string
  all(name: string): string[]
}

const secret = (): string => randomBytes(24).toString('base64url')
const same = (given: string, wanted: string): boolean => Buffer.byteLength(given) === Buffer.byteLength(wanted) && timingSafeEqual(Buffer.from(given), Buffer.from(wanted))

class Session {
  host = ''
  readonly entrance = `/${secret()}`
  readonly finished: Promise<void>
  private finish: () => void = () => {}
  private readonly options: SetupOptions
  private readonly key = secret()
  entered = false
  private readonly windows: boolean
  private readonly stop = new AbortController()
  private folders: SharedFolder[]
  /** Null until the person has seen the names. */
  private hidden: string[] | null
  private offered: Place[] | null = null
  private readonly insides = new Map<string, Promise<Inside | null>>()
  private readonly names = new Map<string, NamesBelow>()
  private code: string
  private workspace: string
  private account: Account | undefined
  private accountAsked = false
  private afterAccount: 'code' | 'service' = 'code'
  private connecting: Promise<void> | null = null
  private service: Service = { installed: false, wholeMachine: false, problem: null }
  private installedAt = 0
  private fresh = false
  private leaving: NodeJS.Timeout | undefined
  private disks: Promise<Place[]> | null = null

  constructor(options: SetupOptions) {
    this.options = options
    this.windows = (options.platform ?? process.platform) === 'win32'
    const config = options.problem ? NOTHING : readConfig(options.dataFolder)
    this.folders = config.folders
    this.hidden = config.connection || config.hidden.length > 0 ? config.hidden : null
    this.code = options.code ?? ''
    this.workspace = options.workspace ?? config.connection?.workspace ?? DEFAULT_WORKSPACE
    this.finished = new Promise((resolve) => (this.finish = resolve))
    this.stay()
  }

  end(): void {
    clearTimeout(this.leaving)
    this.stop.abort()
    this.finish()
  }

  private stay(): void {
    clearTimeout(this.leaving)
    this.leaving = setTimeout(() => this.finish(), LEFT_ALONE_MS).unref()
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const nonce = randomBytes(16).toString('base64')
    const language = languageOfBrowser(request.headers['accept-language'])
    const look: Look = { words: wordsIn(language), language, nonce }
    const url = new URL(request.url ?? '/', `http://${this.host}`)
    if (this.entersOnce(request, url)) {
      response.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': `${this.cookieOfThisPort}=${this.key}; Path=/; HttpOnly; SameSite=Strict` })
      return void response.end()
    }
    if (!this.isAllowed(request)) return send(response, 403, plainPage(look, look.words.refused.title, look.words.refused.lead), nonce)
    const place = url.pathname.slice(1)
    if (place === 'font.woff2') return sendFont(response)
    if (place !== 'doing') this.stay()
    try {
      const { problem } = this.options
      if (problem && place !== 'close') return send(response, 200, problemPage(look, problem, true), nonce)
      const answer = request.method === 'POST' ? await this.change(place, await fieldsOf(request), look) : await this.show(place, url.searchParams, look)
      if (answer === null) send(response, 404, plainPage(look, '404'), nonce)
      else if (typeof answer === 'string') send(response, 200, answer, nonce)
      else {
        response.writeHead(303, { location: `/${answer.to}`, 'cache-control': 'no-store' })
        response.end()
      }
    } catch (error) {
      const problem = asProblem(error)
      send(response, 500, problemPage(look, problem), nonce)
    }
  }

  private get cookieOfThisPort(): string {
    return `setup-${this.host.split(':')[1]}`
  }

  private hasKey(request: IncomingMessage): boolean {
    const given = request.headers.cookie?.split('; ').find((cookie) => cookie.startsWith(`${this.cookieOfThisPort}=`))
    return same(given ?? '', `${this.cookieOfThisPort}=${this.key}`)
  }

  private entersOnce(request: IncomingMessage, url: URL): boolean {
    if (request.method !== 'GET' || request.headers.host !== this.host || !same(url.pathname, this.entrance)) return false
    if (this.entered) return this.hasKey(request)
    this.entered = true
    return true
  }

  private isAllowed(request: IncomingMessage): boolean {
    const reads = request.method === 'GET'
    const fromHere = request.method === 'POST' && request.headers.origin === `http://${this.host}`
    return this.hasKey(request) && request.headers.host === this.host && (reads || fromHere)
  }

  private get connection() {
    return readConfig(this.options.dataFolder).connection
  }

  private get status(): Status | null {
    const status = readStatus(this.options.dataFolder)
    return isRunning(status) && Date.parse(status.at) >= this.installedAt ? status : null
  }

  private get doing(): Doing {
    return { connection: this.connection!, status: this.status, service: this.fresh ? this.service : null, overdue: Date.now() - this.installedAt > REPORT_IN_MS }
  }

  private async start(look: Look, saved = false): Promise<string> {
    if (!this.connection) return this.showFolders(look)
    if (this.fresh) return donePage(look, { ...this.doing, opens: this.options.openAddress !== undefined })
    return managePage(look, { ...this.doing, folders: await this.offer(), hidden: this.hidden ?? [], saved })
  }

  private async show(place: string, query: URLSearchParams, look: Look): Promise<string | { to: string } | null> {
    if (place === '') return this.start(look, query.has('saved'))
    if (place === 'doing') return this.connection ? doing(look, this.doing).text : null
    if (place === 'folders') return this.connection ? { to: '' } : this.showFolders(look)
    if (place === 'browse') return this.browse(look, query.get('folder'))
    if (place === 'hidden') return this.folders.length > 0 ? this.showHidden(look) : { to: '' }
    if (place === 'hidden/names') return namesPart(look, await this.namesOnceLooked()).text
    if (place === 'account') return accountPage(look, { name: this.account?.name ?? '', ...this.fromAccount })
    if (place === 'code') return this.folders.length > 0 ? codePage(look, { code: this.code, workspace: this.workspace, back: this.back }) : { to: '' }
    if (place === 'disconnect') return this.connection ? disconnectPage(look) : { to: '' }
    return null
  }

  private async change(place: string, fields: Fields, look: Look): Promise<string | { to: string } | null> {
    if (place === 'folders') return this.changeFolders(fields, look)
    if (place === 'browse') return this.addFolder(fields.get('path'), look)
    if (place === 'hidden') return this.changeHidden(fields, look)
    if (place === 'account') return this.takeAccount(fields, look)
    if (place === 'code') return this.takeCode(fields, look)
    if (place === 'service') return this.startService()
    if (place === 'disconnect') return this.disconnect(look)
    if (place === 'onward') return this.goOnward(look)
    if (place === 'close') return this.close(look)
    return null
  }

  private async offer(): Promise<OfferedFolder[]> {
    if (!this.offered) {
      const shares = await (this.options.shares ?? (() => sharedHere(this.options.platform)))().catch(() => [])
      this.offered = shares.map(({ name, path }) => ({ name, path: resolve(path) }))
      if (this.folders.length === 0) await this.chooseProjects()
      this.lookForNames()
    }
    for (const { name, path } of this.folders) if (!this.offered.some((place) => place.path === path)) this.offered.push({ name, path })
    return Promise.all(
      this.offered.map(async ({ name, path }) => {
        const chosen = this.folders.find((folder) => folder.path === path)
        return { name: chosen?.name ?? name, path, inside: await this.inside(path), chosen: chosen !== undefined, saves: chosen?.saves ?? false }
      }),
    )
  }

  private inside(path: string): Promise<Inside | null> {
    const inside = this.insides.get(path) ?? lookInside(path)
    this.insides.set(path, inside)
    void inside.then((seen) => seen ?? this.insides.delete(path))
    return inside
  }

  private async chooseProjects(): Promise<void> {
    const insides = await Promise.all(this.offered!.map(({ path }) => this.inside(path)))
    for (const [index, place] of this.offered!.entries()) {
      if (!insides[index]?.projects || soundsPrivate(place.name)) continue
      try {
        this.folders = this.withPlace(this.folders, place)
      } catch {
        // Of two folders one inside the other, the person chooses.
      }
    }
  }

  private withPlace(folders: readonly SharedFolder[], { name, path }: Place): SharedFolder[] {
    const taken = folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())
    return withFolder(folders, { path, name: taken ? undefined : name }, this.hidden ?? [])
  }

  private async showFolders(look: Look, problem?: Problem): Promise<string> {
    const folders = await this.offer()
    return folders.length > 0 ? foldersPage(look, { folders, problem }) : this.browse(look, null)
  }

  private async changeFolders(fields: Fields, look: Look): Promise<string | { to: string }> {
    const offered = await this.offer()
    const [ticked, saving] = [new Set(fields.all('folder')), new Set(fields.all('saves'))]
    const wish = fields.get('do')
    try {
      const kept = this.folders.filter(({ path }) => ticked.has(path))
      const all = offered.filter(({ path, chosen }) => ticked.has(path) && !chosen).reduce((folders, place) => this.withPlace(folders, place), kept)
      const order = offered.map(({ path }) => path)
      this.folders = all.map((folder) => ({ ...folder, saves: saving.has(folder.path) })).sort((one, other) => order.indexOf(one.path) - order.indexOf(other.path))
    } catch (error) {
      const asTicked = offered.map((folder) => ({ ...folder, chosen: ticked.has(folder.path), saves: saving.has(folder.path) }))
      return foldersPage(look, { folders: asTicked, problem: asProblem(error) })
    }
    this.lookForNames()
    if (this.connection) await this.keepChoice()
    if (wish === 'browse') return { to: 'browse' }
    if (this.connection) return { to: '?saved' }
    return this.folders.length === 0 ? this.showFolders(look, new Problem('no_folder')) : { to: 'hidden' }
  }

  private get back(): '/' | '/hidden' {
    return this.connection ? '/' : '/hidden'
  }

  private lookForNames(): NamesBelow[] {
    return this.folders.map(({ path }) => {
      const below = this.names.get(path) ?? namesBelow(path, this.stop.signal)
      this.names.set(path, below)
      return below
    })
  }

  private showHidden(look: Look, attempt: { hidden: string[]; typed: string; problem: Problem } | null = null): string {
    const names = this.lookForNames()
    const found = names.some(({ state }) => state === 'looking') ? null : this.namesIn(names, attempt?.hidden)
    return hiddenPage(look, { ...attempt, names: found, then: this.connection ? 'save' : this.code !== '' && !this.needsAccount ? 'connect' : 'next' })
  }

  private namesIn(names: readonly NamesBelow[], hidden = this.hidden): NamesToHide {
    return namesToHide(together(names), { hidden, folders: this.folders, complete: names.every(({ state }) => state === 'complete') })
  }

  private async namesOnceLooked(): Promise<NamesToHide> {
    const names = this.lookForNames()
    await Promise.all(names.map(({ looked }) => looked))
    return this.namesIn(names)
  }

  private async changeHidden(fields: Fields, look: Look): Promise<string | { to: string }> {
    const typed = fields.get('name').trim()
    const seen = fields.get('seen') !== ''
    const ticked = seen ? fields.all('hide') : chosenNames(await this.namesOnceLooked())
    try {
      this.hidden = withHidden(typed === '' ? ticked : [...ticked, typed], this.folders)
    } catch (error) {
      return this.showHidden(look, { hidden: ticked, typed, problem: asProblem(error) })
    }
    if (this.connection) await this.keepChoice()
    if (!seen || fields.get('do') !== 'next') return { to: 'hidden' }
    if (this.connection) return { to: '?saved' }
    this.afterAccount = 'code'
    return this.needsAccount ? { to: 'account' } : this.goOn(look)
  }

  private async keepChoice(): Promise<void> {
    const { dataFolder, keeper } = this.options
    writeConfig(dataFolder, { ...readConfig(dataFolder), folders: this.folders, hidden: this.hidden ?? [] })
    this.fresh = false
    await keeper.apply()
  }

  private get needsAccount(): boolean {
    return this.windows && !this.accountAsked && this.folders.some(({ path }) => path.startsWith('\\\\'))
  }

  private get fromAccount(): { back: string; connects: boolean } {
    return { back: this.back, connects: this.afterAccount === 'code' && this.code !== '' }
  }

  private async takeAccount(fields: Fields, look: Look): Promise<string | { to: string }> {
    const name = fields.get('name').trim()
    const password = fields.get('password')
    const skips = fields.get('do') === 'skip'
    if (!skips && (name === '' || password === '')) return accountPage(look, { name, missing: true, ...this.fromAccount })
    this.account = skips ? undefined : { name, password }
    this.accountAsked = true
    return this.afterAccount === 'service' ? this.keepRunning() : this.goOn(look)
  }

  private async browse(look: Look, at: string | null, problem?: Problem, typed?: string): Promise<string> {
    this.disks ??= disks(this.options.platform)
    const known = { disks: await this.disks, windows: this.windows, first: (await this.offer()).length === 0, typed }
    try {
      return browsePage(look, { ...known, at: at ? await foldersIn(resolve(at)) : null, problem })
    } catch (error) {
      return browsePage(look, { ...known, at: null, problem: asProblem(error) })
    }
  }

  private async addFolder(written: string, look: Look): Promise<string | { to: string }> {
    const path = written.trim().replace(/^"(.*)"$/, '$1')
    if (path === '') return { to: 'browse' }
    await this.offer()
    try {
      this.folders = withFolder(this.folders, { path }, this.hidden ?? [])
    } catch (error) {
      return this.browse(look, null, asProblem(error), path)
    }
    this.lookForNames()
    if (this.connection) await this.keepChoice()
    return { to: this.connection ? '?saved' : 'folders' }
  }

  private goOn(look: Look): Promise<string | { to: string }> | { to: string } {
    return this.code === '' ? { to: 'code' } : this.connect(look)
  }

  private takeCode(fields: Fields, look: Look): Promise<string | { to: string }> {
    this.code = fields.get('code').trim()
    this.workspace = fields.get('workspace').trim() || this.workspace
    return this.connect(look)
  }

  private async connect(look: Look): Promise<string | { to: string }> {
    this.connecting ??= this.connectAndKeep().finally(() => (this.connecting = null))
    try {
      await this.connecting
      return { to: '' }
    } catch (error) {
      return codePage(look, { code: this.code, workspace: this.workspace, back: this.back, problem: asProblem(error) })
    }
  }

  private async connectAndKeep(): Promise<void> {
    const { dataFolder } = this.options
    writeConfig(dataFolder, { ...readConfig(dataFolder), hidden: this.hidden ?? [] })
    await connectServer({ dataFolder, workspace: this.workspace, code: this.code, folders: this.folders })
    this.code = ''
    this.fresh = true
    await this.install()
  }

  private async install(): Promise<void> {
    this.installedAt = Date.now()
    try {
      this.service = { installed: true, ...(await this.options.keeper.install(this.account)), problem: null }
    } catch (error) {
      this.service = { installed: false, wholeMachine: false, problem: asProblem(error) }
      if (this.service.problem?.kind === 'service_account') this.accountAsked = false
    }
  }

  private async startService(): Promise<{ to: string }> {
    this.afterAccount = 'service'
    return this.needsAccount ? { to: 'account' } : this.keepRunning()
  }

  private async keepRunning(): Promise<{ to: string }> {
    await this.install()
    this.fresh = true
    return { to: '' }
  }

  private async disconnect(look: Look): Promise<string> {
    const told = await disconnectServer(this.options.dataFolder)
    this.fresh = false
    return disconnectedPage(look, told)
  }

  private goOnward(look: Look): string | null {
    if (!this.connection || !this.options.openAddress) return null
    this.options.openAddress(matchingPage(this.connection))
    return this.close(look)
  }

  private close(look: Look): string {
    setTimeout(() => this.finish(), LAST_PAGE_MS)
    return plainPage(look, look.words.closed.title, look.words.closed.lead)
  }
}

const asProblem = (error: unknown): Problem =>
  error instanceof Problem ? error : new Problem('internal', { reason: String((error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown') }, error)

function send(response: ServerResponse, status: number, body: string, nonce: string): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    'cross-origin-opener-policy': 'same-origin',
    'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  })
  response.end(body)
}

const FONT = 'fonts/GeneralSans-Variable.woff2'
const font = (): Buffer => (isSea() ? Buffer.from(getAsset(FONT)) : readFileSync(new URL(`../config/${FONT}`, import.meta.url)))

function sendFont(response: ServerResponse): void {
  response.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' })
  response.end(font())
}

async function fieldsOf(request: IncomingMessage): Promise<Fields> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.byteLength
    if (size > LONGEST_FORM) throw new Problem('internal', { reason: 'form' })
    parts.push(part)
  }
  const values = new URLSearchParams(Buffer.concat(parts).toString('utf8'))
  return { get: (name) => values.get(name) ?? '', all: (name) => values.getAll(name) }
}
