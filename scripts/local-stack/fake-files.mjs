import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

if (process.env.NODE_ENV === 'production') {
  console.error('fake-files: refusing to run with NODE_ENV=production. This is a test double.')
  process.exit(1)
}

const env = (name) => {
  const value = process.env[name]
  if (!value) {
    console.error(`fake-files: ${name} is not set (run it through scripts/local-stack/local-stack.sh)`)
    process.exit(1)
  }
  return value
}

const port = Number(env('LOCAL_STACK_FILES_PORT'))
const callerKeys = env('FILES_CALLER_KEY')
  .split(',')
  .map((x) => crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: x.trim() }, format: 'jwk' }))
const dataDir = path.join(env('LOCAL_STACK_DIR'), 'files')

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const HOME = /^[A-Za-z0-9_.:-]{1,200}$/
const TEXT_NAME = /\.(md|markdown|txt|csv|tsv)$/i
const TEXT_MEDIA = /^(text\/(x-)?markdown|text\/plain|text\/csv|text\/tab-separated-values|application\/csv)\s*(;|$)/i
const SHOWN_INLINE = /^(application\/pdf|image\/(png|jpe?g|gif|webp|svg\+xml|bmp|tiff))\s*(;|$)/i
const PAGE_CHARACTERS = 3000
const LONGEST_LINK_SECONDS = 604_800

class Refusal extends Error {
  constructor(status, error, message, facts = {}) {
    super(message)
    this.status = status
    this.body = { error, message, ...facts }
  }
}
const badRequest = (message) => new Refusal(400, 'bad_request', message)
const misfit = (message) => new Refusal(422, 'bad_request', message)
const noSuchFile = () => new Refusal(404, 'no_such_file', 'no such file')
const noSuchForm = () => new Refusal(404, 'no_such_form', 'this file has no such form')
const idInUse = () => new Refusal(409, 'id_in_use', 'this id belongs to another organisation')
const notBuilt = (what) => new Refusal(501, 'unavailable', `fake-files does not do ${what}`)

function records(name) {
  const directory = path.join(dataDir, name)
  fs.mkdirSync(directory, { recursive: true })
  const placeOf = (id) => path.join(directory, `${id}.json`)
  const stored = fs.readdirSync(directory).filter((entry) => entry.endsWith('.json'))
  const rows = new Map(stored.map((entry) => [path.basename(entry, '.json'), JSON.parse(fs.readFileSync(path.join(directory, entry), 'utf8'))]))
  return {
    get: (id) => rows.get(id),
    ofOrg: (org) => [...rows.values()].filter((row) => row.org === org),
    keep(row) {
      fs.writeFileSync(`${placeOf(row.id)}.part`, JSON.stringify(row))
      fs.renameSync(`${placeOf(row.id)}.part`, placeOf(row.id))
      rows.set(row.id, row)
      return row
    },
    drop(id) {
      fs.rmSync(placeOf(id), { force: true })
      rows.delete(id)
    },
  }
}

const files = records('files')
const documents = records('documents')
const bytesDir = path.join(dataDir, 'bytes')
fs.mkdirSync(bytesDir, { recursive: true })
const bytesAt = (id) => path.join(bytesDir, id)

let lastRevision = 0
const nextRevision = () => (lastRevision = Math.max(lastRevision + 1, Date.now()))
const now = () => new Date().toISOString()
const sum = (rows) => rows.reduce((bytes, row) => bytes + row.told.size, 0)

function uuid(value) {
  if (!UUID.test(value ?? '')) throw badRequest(`"${value}" is no id`)
  return value.toLowerCase()
}

function fileIn(org, id) {
  const file = files.get(uuid(id))
  if (file?.org !== org) throw noSuchFile()
  return file
}

function firstCharacters(file, count) {
  const head = Buffer.alloc(count)
  const opened = fs.openSync(bytesAt(file.id), 'r')
  try {
    return head.toString('latin1', 0, fs.readSync(opened, head, 0, count, 0))
  } finally {
    fs.closeSync(opened)
  }
}

function kindOf(file, name = documents.ofOrg(file.org).find((document) => document.told.file === file.id)?.told.name ?? '') {
  const head = firstCharacters(file, 12)
  if (head.startsWith('%PDF-')) return 'pdf'
  if (/^(\x89PNG\r\n|\xff\xd8\xff|RIFF[^]{4}WEBP)/.test(head)) return 'image'
  const packed = /^(PK\x03\x04|\xd0\xcf\x11\xe0)/.test(head)
  return !packed && (TEXT_NAME.test(name) || TEXT_MEDIA.test(file.told.media)) ? 'text' : 'other'
}

function textPagesOf(file, name) {
  if (kindOf(file, name) !== 'text') return []
  const texts = []
  for (const part of fs.readFileSync(bytesAt(file.id), 'utf8').replace(/\r\n?/g, '\n').split('\f')) {
    let rest = part.replace(/^\n+|\n+$/g, '')
    while (rest.trim()) {
      const end = rest.length > PAGE_CHARACTERS ? rest.lastIndexOf('\n', PAGE_CHARACTERS) + 1 || PAGE_CHARACTERS : rest.length
      texts.push(rest.slice(0, end).trimEnd())
      rest = rest.slice(end).replace(/^\n+/, '')
    }
  }
  return texts.map((text, index) => ({ number: index + 1, width: 595, height: 842, text, read: null }))
}

function requirePdfForm(file) {
  const kind = kindOf(file)
  if (kind === 'other') throw notBuilt('the PDF form of an office file or a drawing')
  if (kind !== 'pdf') throw noSuchForm()
}

function rangeOf(asked, size) {
  const [, first, last] = /^\s*bytes=\s*(\d*)\s*-\s*(\d*)\s*$/.exec(asked ?? '') ?? []
  if (!first && !last) return null
  const start = first ? Number(first) : Math.max(size - Number(last), 0)
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  if (start > end) throw new Refusal(416, 'bad_request', `the asked range is not within the ${size} bytes of this file`)
  return { start, end }
}

function served(file, asked, more = {}) {
  const { size, media } = file.told
  const range = rangeOf(asked, size)
  const headers = { 'content-type': media, 'accept-ranges': 'bytes', 'content-length': range ? range.end - range.start + 1 : size, ...more }
  if (range) headers['content-range'] = `bytes ${range.start}-${range.end}/${size}`
  return { status: range ? 206 : 200, headers, stream: fs.createReadStream(bytesAt(file.id), range ?? {}) }
}

async function upload({ org, params, query, request }) {
  const id = uuid(params.id)
  const home = query.get('home')
  if (!HOME.test(home ?? '')) throw badRequest('home is missing or no home')
  if (query.has('adopt')) throw notBuilt('adopting an object of the old store')
  const requireFree = () => {
    const taken = files.get(id)
    if (taken?.org === org) throw new Refusal(409, 'already_stored', 'a file with this id is already stored', { file: taken.told })
    if (taken) throw idInUse()
  }
  const limit = query.has('limit') ? Number(query.get('limit')) : Infinity
  const requireRoom = (size) => {
    const used = sum(files.ofOrg(org))
    if (used + size > limit) throw new Refusal(507, 'over_limit', `the organisation stores ${used} bytes; its limit is ${limit}`, { used, limit })
  }
  requireFree()
  requireRoom(Number(request.headers['content-length'] ?? 0))
  const source = query.has('from') ? fileIn(org, query.get('from')) : null
  const media = source?.told.media ?? request.headers['content-type'] ?? 'application/octet-stream'
  const arriving = `${bytesAt(id)}.${crypto.randomUUID()}.part`
  const hash = crypto.createHash('sha256')
  let size = 0
  try {
    await pipeline(
      source ? fs.createReadStream(bytesAt(source.id)) : request,
      async function* (chunks) {
        for await (const chunk of chunks) {
          hash.update(chunk)
          size += chunk.length
          yield chunk
        }
      },
      fs.createWriteStream(arriving)
    )
    requireFree()
    requireRoom(size)
    fs.renameSync(arriving, bytesAt(id))
  } finally {
    fs.rmSync(arriving, { force: true })
  }
  const told = { id, home, media, size, sha256: hash.digest('hex'), pages: null, created: now() }
  return { status: 201, body: files.keep({ id, org, told }).told }
}

function dropFile(file) {
  for (const document of documents.ofOrg(file.org)) if (document.told.file === file.id) documents.drop(document.id)
  files.drop(file.id)
  fs.rmSync(bytesAt(file.id), { force: true })
}

function forgetFile({ org, params }) {
  dropFile(fileIn(org, params.id))
  return { status: 204 }
}

function forgetHome({ org, params }) {
  files.ofOrg(org).filter((file) => file.told.home === params.home).forEach(dropFile)
  return { status: 204 }
}

function usage({ org }) {
  const homes = Map.groupBy(files.ofOrg(org), (file) => file.told.home)
  const told = [...homes].map(([home, stored]) => ({ home, files: stored.length, bytes: sum(stored) }))
  return { status: 200, body: { bytes: sum(files.ofOrg(org)), homes: told } }
}

function bytes({ org, params, query, request }) {
  const file = fileIn(org, params.id)
  if (query.get('form') === 'pdf') requirePdfForm(file)
  return served(file, request.headers.range)
}

function thumbnail({ org, params }) {
  const file = fileIn(org, params.id)
  const kind = kindOf(file)
  if (kind === 'image') return served(file)
  throw kind === 'text' ? noSuchForm() : notBuilt('drawing a page')
}

function pages({ org, params, query }) {
  const file = fileIn(org, params.id)
  const from = Math.max(Number(query.get('from') ?? 1), 1)
  const limit = Math.min(Math.max(Number(query.get('limit') ?? 200), 1), 200)
  const all = textPagesOf(file)
  return { status: 200, body: { count: all.length || null, pages: all.slice(from - 1, from - 1 + limit) } }
}

function page({ org, params }) {
  const found = textPagesOf(fileIn(org, params.id)).find(({ number }) => number === Number(params.number))
  if (!found) throw noSuchFile()
  return { status: 200, body: found }
}

const signatureOf = (said) => crypto.createHmac('sha256', env('FILES_GRANT_TOKEN')).update(said).digest('base64url')

async function link({ org, params, json }) {
  const file = fileIn(org, params.id)
  const { name, seconds, form, inline } = await json()
  if (typeof name !== 'string' || !Number.isInteger(seconds) || seconds < 1 || seconds > LONGEST_LINK_SECONDS) throw misfit('a link needs a name and its seconds')
  if (form === 'pdf') requirePdfForm(file)
  const until = Math.floor(Date.now() / 1000) + seconds
  const said = Buffer.from(JSON.stringify({ id: file.id, name, inline: inline === true, until })).toString('base64url')
  return { status: 200, body: { url: `http://localhost:${port}/links/${said}.${signatureOf(said)}`, expires: new Date(until * 1000).toISOString() } }
}

function linked({ params, request }) {
  const [said, signature] = params.signed.split('.')
  if (signature !== signatureOf(said)) throw new Refusal(403, 'not_allowed', 'this link was not signed here')
  const { id, name, inline, until } = JSON.parse(Buffer.from(said, 'base64url').toString())
  if (until * 1000 < Date.now()) throw new Refusal(403, 'not_allowed', 'this link has expired')
  const file = files.get(id)
  if (!file) throw noSuchFile()
  const plain = name.replace(/[\r\n"]/g, '').trim().slice(0, 255) || 'download'
  const shown = inline && SHOWN_INLINE.test(file.told.media) ? 'inline' : 'attachment'
  const ascii = plain.replace(/[^ -~]|\\/g, '_')
  return served(file, request.headers.range, {
    'content-disposition': `${shown}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(plain).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    'access-control-allow-origin': '*',
  })
}

function stateOf(file, { wanted, name, reading }) {
  if (wanted === 'kept') return { state: 'kept' }
  const kind = kindOf(file, name)
  if (kind === 'other') return { state: 'failed', reason: 'unsupported', read_again: false }
  const count = { text: textPagesOf(file, name).length, image: 1, pdf: 0 }[kind]
  const screened = reading.screening.check === 'released' ? 'released' : 'unchecked'
  return { state: 'searchable', pages: count, passages: 0, screened, learned: null }
}

function declaration(org, id, declared) {
  const { file: fileId, scope, name, folder = '', wanted, round = 0, reading } = declared
  if (!scope || !name || !['searchable', 'kept'].includes(wanted) || !reading?.screening) throw misfit('this is no declaration')
  const { priority = 'normal', facts = {}, screening } = reading
  const file = fileIn(org, fileId)
  const before = documents.get(id)
  if (before && before.org !== org) throw idInUse()
  if (screening.check === 'released' && screening.sha256 !== file.told.sha256) throw badRequest('a release names the sha256 of other bytes than this file’s')
  const asked = JSON.stringify({ file: file.id, scope, name, folder, wanted, round, priority, facts, screening })
  if (before?.asked === asked) return before
  const said = { file: file.id, scope, name, folder, wanted, round, reading: { priority, facts, screening: { check: screening.check } } }
  const told = { id, revision: nextRevision(), changed: now(), searchable_passages: 0, progress: null, ...said, ...stateOf(file, said) }
  return { id, org, asked, told }
}

async function declare({ org, params, json }) {
  return { status: 200, body: documents.keep(declaration(org, uuid(params.id), await json())).told }
}

async function declareMany({ org, json }) {
  const { documents: declared } = await json()
  if (!Array.isArray(declared)) throw misfit('documents is no list')
  if (new Set(declared.map(({ id }) => id)).size !== declared.length) throw badRequest('a request declares each document once')
  const rows = declared.map((one) => declaration(org, uuid(one.id), one))
  return { status: 200, body: { documents: rows.map((row) => documents.keep(row).told) } }
}

async function states({ org, json }) {
  const { documents: ids } = await json()
  if (!Array.isArray(ids)) throw misfit('documents is no list')
  const found = ids.map((id) => documents.get(uuid(id))).filter((row) => row?.org === org)
  return { status: 200, body: { documents: found.map((row) => row.told) } }
}

/** The converter's image brings these fonts; here they come from where it takes them. */
const FONTS = `<fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include><dir>${path.resolve(import.meta.dirname, '../../packages/document-design/default/fonts')}</dir></fontconfig>`

/** Converts where this machine has LibreOffice; without it, it says so. */
async function converted(to, name, bytes) {
  const room = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-files-'))
  try {
    const given = path.join(room, `given${path.extname(name)}`)
    const fonts = path.join(room, 'fonts.conf')
    fs.writeFileSync(fonts, FONTS)
    await pipeline(bytes, fs.createWriteStream(given))
    const asked = ['--headless', `-env:UserInstallation=file://${room}/profile`, '--convert-to', to, '--outdir', path.join(room, 'made'), given]
    await promisify(execFile)('soffice', asked, { env: { ...process.env, FONTCONFIG_FILE: fonts } }).catch((error) => {
      throw error.code === 'ENOENT' ? notBuilt('conversions without LibreOffice (soffice) on this machine') : error
    })
    return Readable.from([fs.readFileSync(path.join(room, 'made', `given.${to}`))])
  } finally {
    fs.rmSync(room, { recursive: true, force: true })
  }
}

const pdf = async ({ query, request }) => ({
  status: 200,
  headers: { 'content-type': 'application/pdf' },
  stream: await converted('pdf', query.get('name') ?? '', request),
})

const ofTheWorkspace = createRequire(path.resolve(import.meta.dirname, '../../apps/workspace/package.json'))

async function picture({ org, params, query }) {
  const file = fileIn(org, params.id)
  if (kindOf(file) !== 'image') throw notBuilt('drawing a page')
  const longSide = Number(query.get('long_side') ?? 1600)
  const fitted = { width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true }
  const drawn = await ofTheWorkspace('sharp')(bytesAt(file.id)).flatten({ background: '#fff' }).resize(fitted).jpeg({ quality: 85 }).toBuffer()
  return { status: 200, headers: { 'content-type': 'image/jpeg' }, stream: Readable.from([drawn]) }
}

function documentIn(org, id) {
  const document = documents.get(uuid(id))
  if (document?.org !== org) throw new Refusal(404, 'no_such_document', 'no such document')
  return document
}

function forgetDocument({ org, params }) {
  documents.drop(documentIn(org, params.id).id)
  return { status: 204 }
}

const OPEN = [
  ['GET', '/livez', () => ({ status: 204 })],
  ['GET', '/links/{signed}', linked],
]
const BY_TOKEN = [
  ['PUT', '/v1/documents', declareMany],
  ['POST', '/v1/documents/states', states],
  ['GET', '/v1/documents/{id}', ({ org, params }) => ({ status: 200, body: documentIn(org, params.id).told })],
  ['PUT', '/v1/documents/{id}', declare],
  ['DELETE', '/v1/documents/{id}', forgetDocument],
  ['GET', '/v1/files/{id}', ({ org, params }) => ({ status: 200, body: fileIn(org, params.id).told })],
  ['PUT', '/v1/files/{id}', upload],
  ['DELETE', '/v1/files/{id}', forgetFile],
  ['GET', '/v1/files/{id}/bytes', bytes],
  ['POST', '/v1/files/{id}/link', link],
  ['GET', '/v1/files/{id}/pages', pages],
  ['GET', '/v1/files/{id}/pages/{number}', page],
  ['GET', '/v1/files/{id}/pages/{number}/picture', picture],
  ['GET', '/v1/files/{id}/thumbnail', thumbnail],
  ['DELETE', '/v1/homes/{home}', forgetHome],
  ['GET', '/v1/usage', usage],
  ['POST', '/v1/pdf', pdf],
]

function routed(routes, method, pathname) {
  for (const [takes, pattern, handle] of routes) {
    const found = takes === method && new RegExp(`^${pattern.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`).exec(pathname)
    if (!found) continue
    const params = Object.entries(found.groups ?? {}).map(([name, value]) => [name, decodeURIComponent(value)])
    return { handle, params: Object.fromEntries(params) }
  }
  return null
}

function callerOf(request) {
  const [head, claims, signature] = (/^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1] ?? '').split('.')
  const signed = signature && callerKeys.some((key) => crypto.verify(null, Buffer.from(`${head}.${claims}`), key, Buffer.from(signature, 'base64url')))
  const caller = signed ? JSON.parse(Buffer.from(claims, 'base64url').toString('utf8')) : null
  if (caller?.aud !== 'files' || !caller.org || !(caller.exp > Date.now() / 1000)) throw new Refusal(401, 'not_allowed', 'the caller token is missing or wrong')
  return caller
}

async function answer(request) {
  const { pathname, searchParams: query } = new URL(request.url ?? '/', 'http://fake-files')
  const open = routed(OPEN, request.method, pathname)
  if (open) return open.handle({ params: open.params, request })
  const { org } = callerOf(request)
  const route = routed(BY_TOKEN, request.method, pathname)
  if (!route) throw notBuilt(`${request.method} ${pathname}`)
  const json = async () => {
    const chunks = await Array.fromAsync(request)
    try {
      return Object(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } catch {
      throw misfit('the body is not JSON')
    }
  }
  return route.handle({ org, params: route.params, query, request, json })
}

function refused(error) {
  if (error instanceof Refusal) return { status: error.status, body: error.body, why: error.message }
  console.error(error)
  return { status: 500, body: { error: 'internal', message: String(error) }, why: String(error) }
}

http
  .createServer(async (request, response) => {
    const { status, headers = {}, body, stream, why } = await answer(request).catch(refused)
    request.resume()
    const shown = request.url?.startsWith('/links/') ? '/links/…' : request.url
    if (shown !== '/livez') console.log(`${now()} ${request.method} ${shown} -> ${status}${why ? ` (${why})` : ''}`)
    if (stream) {
      response.writeHead(status, headers)
      return pipeline(stream, response).catch((error) => console.log(`fake-files: ${shown} broke off: ${error.message}`))
    }
    response.writeHead(status, body ? { 'content-type': 'application/json', ...headers } : headers)
    response.end(body && JSON.stringify(body))
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`fake-files: TEST DOUBLE of the file service on http://127.0.0.1:${port}, bytes in ${dataDir} (local stack only)`)
  })
