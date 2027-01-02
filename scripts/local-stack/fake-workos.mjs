import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { flagsMoved, signInPage } from './sign-in-page.mjs'
import {
  MEMBER_IN_PROJECTS, officeFlags, ORG, ORG_PERMISSIONS, PLATFORM, PROJECT_ROLES, RESOURCE_PERMISSIONS, ROLE_PERMISSIONS, USERS, userWith,
} from './workos-office.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('fake-workos: refusing to run with NODE_ENV=production. This is a test double.')
  process.exit(1)
}

const env = (name) => {
  const value = process.env[name]
  if (!value) {
    console.error(`fake-workos: ${name} is not set (run it through scripts/local-stack/local-stack.sh)`)
    process.exit(1)
  }
  return value
}

const uiDir = env('LOCAL_STACK_UI_DIR')
const stackDir = env('LOCAL_STACK_DIR')
const require = createRequire(path.join(uiDir, 'package.json'))
const jose = require('jose')

const hasPlatform = process.env.LOCAL_STACK_PLATFORM_OFFICE === 'true'
const flags = officeFlags({ uiDir, stackDir })

async function signingKey() {
  const file = path.join(stackDir, 'workos-signing-key.json')
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  const { privateKey } = await jose.generateKeyPair('RS256', { extractable: true })
  const jwk = { ...(await jose.exportJWK(privateKey)), kid: 'local-stack', alg: 'RS256', use: 'sig' }
  fs.writeFileSync(file, JSON.stringify(jwk), { mode: 0o600 })
  return jwk
}

const now = () => new Date().toISOString()
const list = (data) => ({ object: 'list', data, list_metadata: { before: null, after: null } })
const userBody = (u) => ({
  object: 'user', id: u.id, email: u.email, email_verified: true, first_name: u.firstName, last_name: u.lastName,
  profile_picture_url: null, created_at: now(), updated_at: now(),
})
const membership = (userId) => {
  const slug = userWith('id', userId)?.role ?? 'admin'
  return {
    object: 'organization_membership', id: `om_${userId}`, user_id: userId, organization_id: ORG.id,
    organization_name: ORG.name, status: 'active', role: { slug }, roles: [{ slug }], created_at: now(), updated_at: now(),
  }
}
const organization = (org = ORG) => ({
  object: 'organization', id: org.id, name: org.name, domains: [], metadata: { home_country: 'at' }, external_id: null,
  created_at: now(), updated_at: now(),
})
const permission = (slug) => ({
  object: 'permission', id: `perm_${slug.replace(/\W/g, '_')}`, slug, name: slug, description: '', system: false,
  resource_type_slug: slug.startsWith('org:') ? 'organization' : slug.split(':')[0], created_at: now(), updated_at: now(),
})
const written = () => ({
  object: 'authorization_resource', id: `local_${Math.random().toString(36).slice(2)}`, external_id: 'local',
  name: 'local', resource_type_slug: 'project', organization_id: ORG.id, role: { slug: 'project-admin' },
  resource: { id: 'local_resource', external_id: 'local', resource_type_slug: 'project' }, source: { type: 'direct' },
  organization_membership_id: 'om_local', created_at: now(), updated_at: now(),
})

const invitations = []
function invite({ email, role_slug: role }) {
  const invitation = {
    object: 'invitation', id: `invitation_${invitations.length + 1}`, email, state: 'pending', role_slug: role ?? 'member',
    organization_id: ORG.id, inviter_user_id: null, accepted_user_id: null, accepted_at: null, revoked_at: null,
    expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(), token: 'local', accept_invitation_url: 'http://localhost/',
    created_at: now(), updated_at: now(),
  }
  invitations.push(invitation)
  return invitation
}

/** The answer to one request, or null for a 404. */
function answer(method, url, publicKey, sent) {
  const p = url.pathname
  const userId = url.searchParams.get('user_id')
  if (p.startsWith('/sso/jwks/') || p === '/oauth2/jwks') return { keys: [publicKey] }
  if (p === '/user_management/organization_memberships') {
    if (url.searchParams.get('organization_id') === PLATFORM.id) return list([])
    return list(userId ? [membership(userId)] : Object.values(USERS).map((u) => membership(u.id)))
  }
  if (p.startsWith('/user_management/organization_memberships/')) return membership(p.split('/').pop().slice(3))
  const email = url.searchParams.get('email')
  const withEmail = (rows) => list(email ? rows.filter((row) => row.email === email) : rows)
  if (p === '/user_management/invitations') return method === 'POST' ? invite(sent) : withEmail(invitations)
  if (p.startsWith('/user_management/invitations/')) {
    const [id, act] = p.split('/').slice(3)
    const invitation = invitations.find((row) => row.id === id)
    if (invitation && act === 'revoke') Object.assign(invitation, { state: 'revoked', revoked_at: now() })
    if (invitation && act === 'accept') {
      const invited = userWith('email', invitation.email)
      Object.assign(invitation, { state: 'accepted', accepted_at: now(), accepted_user_id: invited?.id ?? null })
    }
    return invitation ?? null
  }
  if (p === '/user_management/users') return withEmail(Object.values(USERS).map(userBody))
  if (p.startsWith('/user_management/users/')) {
    const user = userWith('id', p.split('/').pop())
    return user ? userBody(user) : null
  }
  if (/feature[-_]flags/.test(p)) {
    return list(flags.on().map((slug) => ({
      object: 'feature_flag', id: `flag_${slug}`, slug, name: slug, description: '', enabled: true,
      default_value: true, tags: [], created_at: now(), updated_at: now(),
    })))
  }
  if (/\/roles$/.test(p)) {
    return list([{
      object: 'role', id: 'role_member', slug: 'member', name: 'Member', description: '', type: 'EnvironmentRole',
      permissions: ROLE_PERMISSIONS.member, created_at: now(), updated_at: now(),
    }, {
      object: 'role', id: 'role_admin', slug: 'admin', name: 'Admin', description: '', type: 'EnvironmentRole',
      permissions: ORG_PERMISSIONS, created_at: now(), updated_at: now(),
    }])
  }
  const asked = Object.values(USERS).find((user) => p.includes(`/om_${user.id}/`))
  if (/permissions/.test(p)) return list((asked?.role === 'member' ? MEMBER_IN_PROJECTS.permissions : RESOURCE_PERMISSIONS).map(permission))
  if (method === 'GET' && /\/resources\/.*\/role_assignments$/.test(p)) {
    return list(PROJECT_ROLES.map(([user, slug]) => ({
      ...written(), object: 'role_assignment', id: `ra_${user.id}`, organization_membership_id: `om_${user.id}`, role: { slug },
    })))
  }
  if (p.startsWith('/organizations/external_id/')) return hasPlatform ? organization(PLATFORM) : null
  if (p === '/organizations') return list([organization()])
  if (p.startsWith('/organizations/')) return organization()
  if (method !== 'GET') return written()
  return list([])
}

const BROWSER_SESSION = '5m'
const SCRIPT_SESSION = '30d'

async function accessToken(user, lifetime) {
  const jwk = await signingKey()
  const claims = {
    sid: `session_${user.id}`, auth_time: Math.floor(Date.now() / 1000), org_id: ORG.id, organization_name: ORG.name, role: user.role, roles: [user.role],
    permissions: ROLE_PERMISSIONS[user.role], feature_flags: flags.on(), entitlements: [],
  }
  return new jose.SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setSubject(user.id)
    .setIssuer(`https://api.workos.com/user_management/${env('WORKOS_CLIENT_ID')}`)
    .setIssuedAt()
    .setExpirationTime(lifetime)
    .sign(await jose.importJWK(jwk, 'RS256'))
}

async function clientToken(user) {
  const jwk = await signingKey()
  return new jose.SignJWT({ org_id: ORG.id, client_id: 'local-stack-client', scope: 'openid profile email offline_access' })
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setSubject(user.id)
    .setIssuer(`https://${env('LOCAL_STACK_AUTHKIT_DOMAIN')}`)
    .setAudience(`${env('LOCAL_STACK_UI_ORIGIN')}/api/mcp`)
    .setIssuedAt()
    .setExpirationTime(SCRIPT_SESSION)
    .sign(await jose.importJWK(jwk, 'RS256'))
}
const refreshToken = (user) => `local-refresh-${user.id}`

/** What a browser asks for: the sign-in page, the way back into the app with a code, and signing out. */
function browserAnswer(url, codes) {
  const app = env('LOCAL_STACK_UI_ORIGIN')
  const ofTheApp = (address) => address && URL.canParse(address) && new URL(address).origin === app
  if (url.pathname === '/user_management/sessions/logout') {
    const back = url.searchParams.get('return_to')
    return { status: 302, headers: { location: ofTheApp(back) ? back : app } }
  }
  if (url.pathname !== '/user_management/authorize') return null
  const asked = url.searchParams
  if (!ofTheApp(asked.get('redirect_uri'))) return { status: 400, body: `fake-workos signs in to ${app} only, not to ${asked.get('redirect_uri')}` }
  const moved = asked.has('flags_shown') ? flagsMoved(asked) : []
  if (moved.length > 0) flags.change(moved)
  const user = userWith('email', asked.get('login_hint'))
  if (!user) return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: signInPage(asked, flags) }
  const code = crypto.randomUUID()
  codes.set(code, { user, challenge: asked.get('code_challenge') })
  const back = new URL(asked.get('redirect_uri'))
  back.searchParams.set('code', code)
  if (asked.has('state')) back.searchParams.set('state', asked.get('state'))
  return { status: 302, headers: { location: back.href } }
}

/** A session for a code of `browserAnswer`, once, or for a refresh token, with the flags as they are now. */
async function authenticate(sent, codes) {
  const { user, challenge } = codes.get(sent.code) ?? { user: Object.values(USERS).find((person) => refreshToken(person) === sent.refresh_token) }
  codes.delete(sent.code)
  const proves = !challenge || crypto.createHash('sha256').update(sent.code_verifier ?? '').digest('base64url') === challenge
  if (!user || !proves) return { status: 400, body: { error: 'invalid_grant', error_description: 'fake-workos knows no such code or refresh token' } }
  const body = {
    user: userBody(user), organization_id: ORG.id, access_token: await accessToken(user, BROWSER_SESSION), refresh_token: refreshToken(user),
    authentication_method: 'Password',
  }
  return { status: 200, body }
}

async function serve() {
  const port = Number(env('LOCAL_STACK_WORKOS_PORT'))
  const jwk = await signingKey()
  const publicKey = { kty: jwk.kty, n: jwk.n, e: jwk.e, kid: jwk.kid, alg: 'RS256', use: 'sig' }
  const codes = new Map()
  const answerTo = async (req, url) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const sent = req.headers['content-type']?.includes('json') && chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}
    const page = browserAnswer(url, codes)
    if (page) return page
    if (url.pathname === '/user_management/authenticate') return authenticate(sent, codes)
    const body = answer(req.method ?? 'GET', url, publicKey, sent)
    return body === null ? { status: 404, body: { message: 'not found' } } : { status: 200, body }
  }
  http
    .createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const refused = (error) => ({ status: 400, body: { message: `fake-workos: ${error.message}` } })
      const { status, headers = { 'content-type': 'application/json' }, body } = await answerTo(req, url).catch(refused)
      console.log(`${now()} ${req.method} ${url.pathname} -> ${status}`)
      res.writeHead(status, headers)
      res.end(typeof body === 'object' ? JSON.stringify(body) : body)
    })
    .listen(port, '127.0.0.1', () => {
      console.log(`fake-workos: TEST DOUBLE of the WorkOS API on http://127.0.0.1:${port} (not WorkOS; local stack only)`)
      console.log(`fake-workos: users ${Object.keys(USERS).join(', ')} in "${ORG.name}"; flags ${flags.on().join(', ')}`)
    })
}

function named(name) {
  const user = USERS[name]
  if (!user) throw new Error(`unknown user "${name}"; known: ${Object.keys(USERS).join(', ')}`)
  return user
}

async function mint(name) {
  const user = named(name)
  const ironSession = require('iron-session')
  const sessionUser = {
    object: 'user', id: user.id, email: user.email, emailVerified: true, firstName: user.firstName,
    lastName: user.lastName, profilePictureUrl: null, lastSignInAt: now(), createdAt: now(), updatedAt: now(),
    externalId: null, metadata: {},
  }
  const sealed = await ironSession.sealData(
    { accessToken: await accessToken(user, SCRIPT_SESSION), refreshToken: refreshToken(user), user: sessionUser },
    { password: env('WORKOS_COOKIE_PASSWORD'), ttl: 0 }
  )
  process.stdout.write(`${sealed}\n`)
}

function changeFlags(words) {
  if (words.length > 0) flags.change(words)
  const on = new Set(flags.on())
  for (const [slug, kind] of flags.kinds) console.log(`${on.has(slug) ? 'on ' : 'off'}  ${slug.padEnd(28)} ${kind}`)
}

const [command, ...words] = process.argv.slice(2)
const commands = {
  serve,
  mint: () => mint(words[0] ?? 'anna'),
  token: async () => console.log(await clientToken(named(words[0] ?? 'anna'))),
  flags: () => changeFlags(words.flatMap((word) => word.split(',')).filter(Boolean)),
}
if (!Object.hasOwn(commands, command)) {
  console.error('usage: node fake-workos.mjs serve | mint <user> | token <user> | flags [all|default|none|+flag|-flag ...]')
  process.exit(2)
}
try {
  await commands[command]()
} catch (error) {
  console.error(`fake-workos: ${error.message}`)
  process.exit(1)
}
