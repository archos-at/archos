import { randomBytes, timingSafeEqual } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getAsset, isSea } from 'node:sea'
import { isShare, readConfig, type SharedFolder, type WantedFolder, withFolder, withHidden, withUnopenedShare, writeConfig } from '../config/config.ts'
import { languageOfBrowser } from '../config/language.ts'
import { asProblem, Problem } from '../config/problem.ts'
import { DEFAULT_WORKSPACE, PROGRAM_VERSION } from '../config/product.ts'
import type { OnMac } from '../install/index.ts'
import { connectServer, disconnectServer, officeOf } from '../link/connect.ts'
import { latestLooks, recordPath } from '../link/record.ts'
import { isRunning, readStatus, type Status } from '../link/status.ts'
import { readableCode } from '../link/wire.ts'
import { disks, foldersIn, type Place, sharedHere } from './disks.ts'
import { type Inside, lookInside } from './inside.ts'
import { chosenNames, namesToHide } from './names-to-hide.ts'
import { olderVersion } from './older-version.ts'
import { soundsPrivate } from './private-names.ts'
import { type NamesBelow, namesBelow, together } from './repeated-names.ts'
import { accountPage, browsePage, codePage, disconnectedPage, disconnectPage, type Doing, doing, donePage, foldersPage, hiddenPage, type Look, lookedPage, managePage, matchingPage, type NamesToHide, namesPart, type OfferedFolder, officeName, plainPage, problemPage, removedPage, removePage, renewPage, type Service } from './views.ts'
import { wordsIn } from './words.ts'

const LONGEST_FORM = 65_536
const LEFT_ALONE_MS = 60 * 60_000
const REPORT_IN_MS = 45_000
const LAST_PAGE_MS = 300
const REMOVED_PAGE_MS = 60_000
const LOOKS_SHOWN = 300
const NOTHING = { folders: [], hidden: [], connection: null }

export interface Account {
  name: string
  password: string
}

export interface Keeper {
  install(account?: Account): Promise<{ wholeMachine: boolean; onMac?: OnMac }>
  apply(): Promise<void>
  remove(): Promise<void>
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
  private hidden: string[] | null
  private offered: Place[] | null = null
  private readonly insides = new Map<string, Promise<Inside | null>>()
  private readonly names = new Map<string, NamesBelow>()
  private readonly cameAlong: string
  private code: string
  private asked: { by: string; name: string | null; answer: Promise<string> } | null = null
  private workspace: string
  private account: Account | undefined
  private accountAsked = false
  private afterAccount: 'folders' | 'code' | 'service' = 'code'
  private connecting: Promise<void> | null = null
  private service: Service = { installed: false, wholeMachine: false, problem: null }
  private installedAt = 0
  private fresh = false
  private older: string | null
  private leaving: NodeJS.Timeout | undefined
  private disks: Promise<Place[]> | null = null

  constructor(options: SetupOptions) {
    this.options = options
    this.windows = (options.platform ?? process.platform) === 'win32'
    const config = options.problem ? NOTHING : readConfig(options.dataFolder)
    this.folders = config.folders
    this.older = config.connection && olderVersion(options.dataFolder)
    this.hidden = config.connection || config.hidden.length > 0 ? config.hidden : null
    this.cameAlong = this.code = asCode(options.code ?? '')
    this.workspace = options.workspace ?? config.connection?.workspace ?? DEFAULT_WORKSPACE
    this.finished = new Promise((resolve) => (this.finish = resolve))
    this.stay()
    if (this.code !== '' && !options.problem && !config.connection) void this.askWhose()
  }

  end(): void {
    clearTimeout(this.leaving)
    this.stop.abort()
    this.finish()
  }

  private stay(leavesIn = LEFT_ALONE_MS): void {
    clearTimeout(this.leaving)
    this.leaving = setTimeout(() => this.finish(), leavesIn).unref()
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const nonce = randomBytes(16).toString('base64')
    const language = languageOfBrowser(request.headers['accept-language'])
    const look: Look = { words: wordsIn(language), office: () => this.office, language, nonce }
    const url = new URL(request.url ?? '/', `http://${this.host}`)
    if (this.entersOnce(request, url)) {
      response.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': `${this.cookieOfThisPort}=${this.key}; Path=/; HttpOnly; SameSite=Strict` })
      return void response.end()
    }
    const place = url.pathname.slice(1)
    if (place === 'font.woff2') return sendFont(response)
    if (!this.isAllowed(request)) return send(response, 403, plainPage(look, look.words.refused.title, look.words.refused.lead), nonce)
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
    const { status } = this
    const closed = new Set(status?.folders.filter(({ problem }) => problem !== null).map(({ name }) => name))
    const needsOther = this.windows && this.folders.some(({ name, path }) => closed.has(name) && isShare(path))
    return { connection: this.connection!, status, needsOther, service: this.fresh ? this.service : null, overdue: Date.now() - this.installedAt > REPORT_IN_MS }
  }

  private async start(look: Look, saved = false): Promise<string> {
    if (!this.connection) return this.showFolders(look)
    if (this.older !== null) return renewPage(look, { here: this.older, opened: PROGRAM_VERSION })
    if (this.fresh) return donePage(look, { ...this.doing, opens: this.options.openAddress !== undefined })
    return managePage(look, { ...this.doing, folders: await this.offer(), hidden: this.hidden ?? [], saved })
  }

  private async show(place: string, query: URLSearchParams, look: Look): Promise<string | { to: string } | null> {
    if (place === '') return this.start(look, query.has('saved'))
    if (place === 'doing') return this.connection ? doing(look, this.doing).text : null
    if (place === 'folders') return this.connection ? { to: '' } : this.showFolders(look)
    if (place === 'office') return this.office === undefined ? null : this.askWhose().then((name) => officeName(name).text, () => '')
    if (place === 'browse') return this.browse(look, query.get('folder'))
    if (place === 'hidden') return this.folders.length > 0 ? this.showHidden(look) : { to: '' }
    if (place === 'hidden/names') return namesPart(look, await this.namesOnceLooked()).text
    if (place === 'account' && this.connection && this.afterAccount === 'code') this.afterAccount = 'service'
    if (place === 'account') return accountPage(look, { name: this.account?.name ?? '', ...this.fromAccount })
    if (place === 'code') return this.folders.length > 0 ? codePage(look, { code: this.code, workspace: this.workspace, back: this.back }) : { to: '' }
    if (place === 'looked') return this.connection ? lookedPage(look, latestLooks(recordPath(this.options.dataFolder), LOOKS_SHOWN)) : { to: '' }
    if (place === 'disconnect') return this.connection ? disconnectPage(look) : { to: '' }
    if (place === 'remove') return removePage(look)
    return null
  }

  private async change(place: string, fields: Fields, look: Look): Promise<string | { to: string } | null> {
    if (place === 'folders') return this.changeFolders(fields, look)
    if (place === 'browse') return this.addFolder(fields.get('path'), look)
    if (place === 'hidden') return this.changeHidden(fields, look)
    if (place === 'account') return this.takeAccount(fields, look)
    if (place === 'code') return this.takeCode(fields, look)
    if (place === 'service') return this.startService()
    if (place === 'renew') return this.renew(fields)
    if (place === 'disconnect') return this.disconnect(look)
    if (place === 'remove') return this.remove(look)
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
    return this.withWanted(folders, { path, name: taken ? undefined : name })
  }

  private withWanted(folders: readonly SharedFolder[], wanted: WantedFolder): SharedFolder[] {
    try {
      return withFolder(folders, wanted, this.hidden ?? [])
    } catch (error) {
      const { kind, details } = asProblem(error)
      if (!this.windows || kind !== 'share_closed') throw error
      return withUnopenedShare(folders, details.path!, this.hidden ?? [])
    }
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
    return this.needsAccount ? { to: 'account' } : this.goOn(look, fields)
  }

  private async keepChoice(): Promise<void> {
    const { dataFolder, keeper } = this.options
    writeConfig(dataFolder, { ...readConfig(dataFolder), folders: this.folders, hidden: this.hidden ?? [] })
    this.fresh = false
    await keeper.apply()
  }

  private get usesNetwork(): boolean {
    return this.folders.some(({ path }) => isShare(path))
  }

  private get needsAccount(): boolean {
    return this.windows && !this.accountAsked && this.usesNetwork
  }

  private get fromAccount(): { back: string; connects: boolean } {
    return { back: this.afterAccount === 'folders' && !this.connection ? '/folders' : this.back, connects: this.afterAccount === 'code' && this.code !== '' }
  }

  private async takeAccount(fields: Fields, look: Look): Promise<string | { to: string }> {
    const name = fields.get('name').trim()
    const password = fields.get('password')
    const skips = fields.get('do') === 'skip'
    if (!skips && (name === '' || password === '')) return accountPage(look, { name, missing: true, ...this.fromAccount })
    this.account = skips ? undefined : { name, password }
    this.accountAsked = true
    if (this.afterAccount === 'folders' && (skips || !this.connection)) return { to: this.connection ? '?saved' : 'folders' }
    return this.afterAccount === 'code' ? this.goOn(look, fields) : this.keepRunning()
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
    const usedNetwork = this.usesNetwork
    try {
      this.folders = this.withWanted(this.folders, { path })
    } catch (error) {
      return this.browse(look, null, asProblem(error), path)
    }
    this.lookForNames()
    if (this.connection) await this.keepChoice()
    if (!usedNetwork && this.needsAccount) {
      this.afterAccount = 'folders'
      return { to: 'account' }
    }
    return { to: this.connection ? '?saved' : 'folders' }
  }

  private goOn(look: Look, fields: Fields): Promise<string | { to: string }> | { to: string } {
    return this.code === '' ? { to: 'code' } : this.connect(look, fields.get('office'))
  }

  private takeCode(fields: Fields, look: Look): Promise<string | { to: string }> {
    this.code = asCode(fields.get('code'))
    this.workspace = fields.get('workspace').trim() || this.workspace
    return this.connect(look, fields.get('office'))
  }

  private get askedBy(): string {
    return `${this.workspace} ${this.code}`
  }

  private get office(): string | null | undefined {
    if (this.asked?.by === this.askedBy) return this.asked.name
    return this.code !== '' && this.code === this.cameAlong ? null : undefined
  }

  private askWhose(): Promise<string> {
    if (this.asked?.by === this.askedBy) return this.asked.answer
    const asked = { by: this.askedBy, name: null as string | null, answer: officeOf({ dataFolder: this.options.dataFolder, workspace: this.workspace, code: this.code }) }
    this.asked = asked
    asked.answer.then(
      (name) => (asked.name = name),
      () => this.asked === asked && (this.asked = null),
    )
    return asked.answer
  }

  /** A code that came along may be a stranger's: the page it is agreed on has to have named its office. */
  private async wasNamed(shown: string): Promise<boolean> {
    if (this.office === undefined && shown === '') return true
    return shown === (this.office ?? (await this.askWhose()))
  }

  private async connect(look: Look, shown: string): Promise<string | { to: string }> {
    const page = (problem?: Problem) => codePage(problem?.kind === 'code' ? { ...look, office: () => undefined } : look, { code: this.code, workspace: this.workspace, back: this.back, problem })
    try {
      if (!(await this.wasNamed(shown))) return page()
      this.connecting ??= this.connectAndKeep().finally(() => (this.connecting = null))
      await this.connecting
      return { to: '' }
    } catch (error) {
      return page(asProblem(error))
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
      this.service = { installed: true, ...(await this.options.keeper.install(this.usesNetwork ? this.account : undefined)), problem: null }
    } catch (error) {
      this.service = { installed: false, wholeMachine: false, problem: asProblem(error) }
      if (this.service.problem?.kind === 'service_account') this.accountAsked = false
    }
  }

  private async startService(): Promise<{ to: string }> {
    this.afterAccount = 'service'
    return this.needsAccount ? { to: 'account' } : this.keepRunning()
  }

  private async renew(fields: Fields): Promise<{ to: string }> {
    const agreed = this.connection !== null && this.older !== null && fields.get('do') === 'renew'
    this.older = null
    return agreed ? this.keepRunning() : { to: '' }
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

  private async remove(look: Look): Promise<string> {
    const told = this.connection === null || (await disconnectServer(this.options.dataFolder))
    await this.options.keeper.remove()
    this.stay(REMOVED_PAGE_MS)
    return removedPage(look, told)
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

const asCode = (typed: string): string => readableCode(typed) ?? typed.trim()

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
