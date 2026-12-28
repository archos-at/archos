import { randomBytes, timingSafeEqual } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { readConfig, type SharedFolder, withFolder, withHidden, writeConfig } from '../config/config.ts'
import { languageOfBrowser } from '../config/language.ts'
import { Problem } from '../config/problem.ts'
import { DEFAULT_WORKSPACE } from '../config/product.ts'
import { connectServer, disconnectServer, serverName } from '../link/connect.ts'
import { isRunning, readStatus, type Status } from '../link/status.ts'
import { type Count, countFiles } from './found.ts'
import { disks, foldersIn, type Place, sharedHere } from './disks.ts'
import { type NamesBelow, namesBelow, together } from './repeated-names.ts'
import { accountPage, browsePage, codePage, disconnectedPage, disconnectPage, donePage, foldersPage, type FoundNames, foundNames, hiddenPage, type Look, managePage, plainPage, problemPage } from './views.ts'
import { wordsIn } from './words.ts'

const LONGEST_FORM = 65_536
const LEFT_ALONE_MS = 60 * 60_000
const REPORT_IN_MS = 45_000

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
}

export interface Setup {
  address: string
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
  return { address: `http://${session.host}${session.entrance}`, finished: session.finished, close }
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
  private entered = false
  private readonly windows: boolean
  private readonly stop = new AbortController()
  private folders: SharedFolder[]
  private hidden: string[]
  private readonly names = new Map<string, NamesBelow>()
  private code: string
  private workspace: string
  private account: Account | undefined
  private accountAsked = false
  private afterAccount: 'code' | 'service' = 'code'
  private connecting: Promise<void> | null = null
  private count: Count | null = null
  private service: { installed: boolean; wholeMachine: boolean; problem: Problem | null } = { installed: false, wholeMachine: false, problem: null }
  private installedAt = 0
  /** Set once this visit has connected, so that `/` keeps showing what was found. */
  private fresh = false
  private leaving: NodeJS.Timeout | undefined
  private places: Promise<{ shared: Place[]; disks: Place[] }> | null = null

  constructor(options: SetupOptions) {
    this.options = options
    this.windows = (options.platform ?? process.platform) === 'win32'
    const config = readConfig(options.dataFolder)
    this.folders = config.folders
    this.hidden = config.hidden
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
    this.stay()
    const place = url.pathname.slice(1)
    try {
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

  private start(look: Look, saved = false): string {
    const connection = this.connection
    if (!connection) return foldersPage(look, { folders: this.folders })
    return (this.fresh && this.done(look)) || managePage(look, { connection, folders: this.folders, hidden: this.hidden, status: this.status, saved })
  }

  private async show(place: string, query: URLSearchParams, look: Look): Promise<string | { to: string } | null> {
    if (place === '') return this.start(look, query.has('saved'))
    if (place === 'folders') return this.connection ? { to: '' } : foldersPage(look, { folders: this.folders })
    if (place === 'browse') return this.browse(look, query.get('folder'))
    if (place === 'hidden') return this.folders.length > 0 ? this.showHidden(look) : { to: 'folders' }
    if (place === 'hidden/names') return this.namesOnceLooked(look)
    if (place === 'account') return accountPage(look, { name: this.account?.name ?? '', back: this.back })
    if (place === 'code') return this.folders.length > 0 ? codePage(look, { code: this.code, workspace: this.workspace, back: this.back }) : { to: 'folders' }
    if (place === 'done') return this.done(look) ?? { to: '' }
    if (place === 'disconnect') return this.connection ? disconnectPage(look) : { to: '' }
    return null
  }

  private async change(place: string, fields: Fields, look: Look): Promise<string | { to: string } | null> {
    if (place === 'folders') return this.changeFolders(fields, look)
    if (place === 'browse') return this.addFolder(fields.get('path'), look)
    if (place === 'hidden') return this.changeHidden(fields, look)
    if (place === 'account') return this.takeAccount(fields, look)
    if (place === 'code') return this.connect(fields, look)
    if (place === 'service') return this.askForAccount('service') ? { to: 'account' } : this.keepRunning()
    if (place === 'disconnect') return this.disconnect(look)
    if (place === 'close') return this.close(look)
    return null
  }

  private async changeFolders(fields: Fields, look: Look): Promise<string | { to: string }> {
    const saving = new Set(fields.all('saves'))
    this.folders = this.folders.map((folder) => ({ ...folder, saves: saving.has(folder.name) }))
    const wish = fields.get('do')
    if (wish.startsWith('remove:')) this.folders = this.folders.filter((_, index) => index !== Number(wish.slice('remove:'.length)))
    if (this.connection) await this.keepChoice()
    if (wish === 'browse') return { to: 'browse' }
    if (this.connection) return { to: '?saved' }
    if (wish !== 'next') return { to: 'folders' }
    if (this.folders.length === 0) return foldersPage(look, { folders: this.folders, problem: new Problem('no_folder') })
    return { to: 'hidden' }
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

  private showHidden(look: Look, attempt: { hidden: readonly string[]; typed: string; problem: Problem } | null = null): string {
    const names = this.lookForNames()
    const found = names.some(({ state }) => state === 'looking') ? null : foundOf(names)
    return hiddenPage(look, { hidden: this.hidden, ...attempt, found, connected: this.connection !== null })
  }

  private async namesOnceLooked(look: Look): Promise<string> {
    const names = this.lookForNames()
    await Promise.all(names.map(({ looked }) => looked))
    return foundNames(look, foundOf(names), this.hidden).text
  }

  private async changeHidden(fields: Fields, look: Look): Promise<string | { to: string }> {
    const ticked = fields.all('hide')
    const typed = fields.get('name').trim()
    try {
      this.hidden = withHidden(typed === '' ? ticked : [...ticked, typed], this.folders)
    } catch (error) {
      return this.showHidden(look, { hidden: ticked, typed, problem: asProblem(error) })
    }
    if (this.connection) await this.keepChoice()
    if (fields.get('do') !== 'next') return { to: 'hidden' }
    if (this.connection) return { to: '?saved' }
    return { to: this.askForAccount('code') ? 'account' : 'code' }
  }

  private async keepChoice(): Promise<void> {
    const { dataFolder, keeper } = this.options
    writeConfig(dataFolder, { ...readConfig(dataFolder), folders: this.folders, hidden: this.hidden })
    this.fresh = false
    await keeper.apply()
  }

  /** On Windows the service's own account is a stranger on every other device. */
  private askForAccount(then: 'code' | 'service'): boolean {
    this.afterAccount = then
    return this.windows && !this.accountAsked && this.folders.some(({ path }) => path.startsWith('\\\\'))
  }

  private async takeAccount(fields: Fields, look: Look): Promise<string | { to: string }> {
    const name = fields.get('name').trim()
    const password = fields.get('password')
    const skips = fields.get('do') === 'skip'
    if (!skips && (name === '' || password === '')) return accountPage(look, { name, missing: true, back: this.back })
    this.account = skips ? undefined : { name, password }
    this.accountAsked = true
    return this.afterAccount === 'service' ? this.keepRunning() : { to: 'code' }
  }

  private async browse(look: Look, at: string | null, problem?: Problem, typed?: string): Promise<string> {
    this.places ??= Promise.all([sharedHere(this.options.platform), disks(this.options.platform)]).then(([shared, found]) => ({ shared, disks: found }))
    const { shared, disks: found } = await this.places
    const step = this.connection ? undefined : 1
    const frame = { shared, disks: found, windows: this.windows, step, typed } as const
    try {
      return browsePage(look, { ...frame, at: at ? await foldersIn(resolve(at)) : null, problem })
    } catch (error) {
      return browsePage(look, { ...frame, at: null, problem: asProblem(error) })
    }
  }

  private async addFolder(written: string, look: Look): Promise<string | { to: string }> {
    const path = written.trim().replace(/^"(.*)"$/, '$1')
    if (path === '') return { to: 'browse' }
    try {
      this.folders = withFolder(this.folders, { path }, this.hidden)
    } catch (error) {
      return this.browse(look, null, asProblem(error), path)
    }
    this.lookForNames()
    if (this.connection) await this.keepChoice()
    return { to: this.connection ? '?saved' : 'folders' }
  }

  private async connect(fields: Fields, look: Look): Promise<string | { to: string }> {
    if (this.connecting) await this.connecting.catch(() => {})
    else {
      this.code = fields.get('code').trim()
      this.workspace = fields.get('workspace').trim() || this.workspace
      this.connecting = this.connectAndKeep()
      try {
        await this.connecting
      } catch (error) {
        return codePage(look, { code: this.code, workspace: this.workspace, back: this.back, problem: asProblem(error) })
      } finally {
        this.connecting = null
      }
    }
    return { to: 'done' }
  }

  private async connectAndKeep(): Promise<void> {
    const { dataFolder } = this.options
    writeConfig(dataFolder, { ...readConfig(dataFolder), hidden: this.hidden })
    await connectServer({ dataFolder, workspace: this.workspace, code: this.code, folders: this.folders })
    this.code = ''
    this.fresh = true
    this.count = countFiles(this.folders, this.hidden, this.stop.signal)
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

  private async keepRunning(): Promise<{ to: string }> {
    await this.install()
    this.fresh = true
    this.count ??= countFiles(this.folders, this.hidden, this.stop.signal)
    return { to: 'done' }
  }

  private done(look: Look): string | null {
    const connection = this.connection
    if (!connection || !this.count) return null
    const overdue = Date.now() - this.installedAt > REPORT_IN_MS
    return donePage(look, { connection, server: serverName(), count: this.count, status: this.status, service: this.service, overdue })
  }

  private async disconnect(look: Look): Promise<string> {
    const told = await disconnectServer(this.options.dataFolder)
    this.fresh = false
    return disconnectedPage(look, told)
  }

  private close(look: Look): string {
    setTimeout(() => this.finish(), 500)
    return plainPage(look, look.words.closed.title, look.words.closed.lead)
  }
}

const foundOf = (names: readonly NamesBelow[]): FoundNames => ({ names: together(names), complete: names.every(({ state }) => state === 'complete') })

const asProblem = (error: unknown): Problem =>
  error instanceof Problem ? error : new Problem('internal', { reason: String((error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown') }, error)

function send(response: ServerResponse, status: number, body: string, nonce: string): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    'cross-origin-opener-policy': 'same-origin',
    'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  })
  response.end(body)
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
