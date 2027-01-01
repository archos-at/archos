import type { Connection } from '../config/config.ts'
import type { Language } from '../config/language.ts'
import { type Words, wordsFor, wordsForReported } from '../config/problem-words.ts'
import { Problem } from '../config/problem.ts'
import { PRODUCT_NAME } from '../config/product.ts'
import type { OnMac } from '../install/index.ts'
import { type Looked, onOneVisibleLine } from '../link/record.ts'
import type { Status } from '../link/status.ts'
import type { FolderPage, Place } from './disks.ts'
import { html, Markup } from './html.ts'
import type { Inside } from './inside.ts'
import { PAGE_SCRIPT } from './page-script.ts'
import { STYLE } from './style.ts'
import type { SetupWords } from './words.ts'

export interface Look {
  words: SetupWords
  office: () => string | null | undefined
  language: Language
  /** Lets this page's own style and script run, and nothing else. */
  nonce: string
}

const HALF = html`<path pathLength="1" d="M44 13.36L60 22.6L60 45.69L44 36.45L12 54.93L12 31.83Z"/>`
const OTHER_HALF = html`<path pathLength="1" d="M52 82.64L36 73.4L36 50.31L52 59.55L84 41.07L84 64.17Z"/>`
/** Drawn in lines, and filled from below with `--read`, the share of the files that are read. */
const MARK = html`<div class="mark" aria-hidden="true"><svg class="half" viewBox="0 0 96 96">${HALF}</svg><svg class="half other" viewBox="0 0 96 96">${OTHER_HALF}</svg><svg class="filled" viewBox="0 0 96 96">${HALF}${OTHER_HALF}</svg></div>`
/** Stands in front of the page while it connects: the two halves look for each other until the next page locks them. */
const MEETING = html`<div class="meeting" role="status" tabindex="-1" hidden>${MARK}<p></p></div>`
const BRAND = html`<header class="brand"><svg viewBox="0 0 96 96" aria-hidden="true"><path d="M44 13.36L60 22.6L60 45.69L44 36.45L12 54.93L12 31.83ZM52 82.64L36 73.4L36 50.31L52 59.55L84 41.07L84 64.17Z"/></svg>${PRODUCT_NAME}</header>`
const WINDOW_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#0f0e0d"/><path transform="translate(16 16)" fill="#fafaf9" d="M44 13.36L60 22.6L60 45.69L44 36.45L12 54.93L12 31.83ZM52 82.64L36 73.4L36 50.31L52 59.55L84 41.07L84 64.17Z"/></svg>')}`
const FOLDER = html`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5a1 1 0 0 1 1-1h4l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z"/></svg>`
const PLUS = html`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>`
const DOWN = html`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 8l4.5 4.5L14.5 8"/></svg>`

export const officeName = (office: string): Markup => html`<span>${office}</span>`
function officeLine(look: Look): Markup | null {
  const office = look.office()
  return office === undefined ? null : html`<p class="office" aria-live="polite"${office === null && html` data-later="/office"`}>${office}</p>`
}

interface PageParts {
  first?: boolean
  title: string
  lead?: string
  problem?: Problem | null
  body?: Markup
}

function frame({ words, language, nonce }: Look, title: string, main: Markup, header: Markup | null = BRAND): string {
  return html`<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${title.replace(/\.$/, '')} · ${words.windowTitle}</title><link rel="icon" href="${WINDOW_ICON}"><link rel="preload" href="/font.woff2" as="font" type="font/woff2" crossorigin><style nonce="${nonce}">${new Markup(STYLE)}</style></head>
<body><div class="page">${header}${main}</div>${MEETING}<script type="module" nonce="${nonce}">${new Markup(PAGE_SCRIPT)}</script></body></html>`.text
}

const page = (look: Look, { first, title, lead, problem, body }: PageParts): string =>
  frame(look, title, html`<main>${first && officeLine(look)}<h1>${title}</h1>${lead && html`<p class="lead">${lead}</p>`}${problem && faultNotice(wordsFor(problem, look.language))}${body}</main>`)

const faultNotice = ({ title, hint }: Words): Markup => html`<div class="notice fault" role="alert"><p class="name">${title}</p><p class="small">${hint}</p></div>`

const onEnter = (wish: string): Markup => html`<button name="do" value="${wish}" hidden></button>`

const form = (action: string, body: Markup): Markup => html`<form method="post" action="/${action}" autocomplete="off">${body}</form>`

export interface OfferedFolder extends Place {
  inside: Inside | null
  chosen: boolean
  saves: boolean
}

function folderList({ words: { folders: words } }: Look, folders: readonly OfferedFolder[], { asksToSave, saved }: { asksToSave: boolean; saved?: string | false }): Markup {
  return html`<ul class="list">${folders.map(
    ({ name, path, inside, chosen, saves }) => html`<li class="folder"><label class="main"><input class="box" type="checkbox" name="folder" value="${path}"${chosen && html` checked`}><span class="what"><span class="head"><span class="name">${name}</span><span class="note where" title="${path}">${path}</span></span>${inside && html`<span class="note">${words.inside(inside.folders, inside.latest)}</span>`}</span></label>
${asksToSave ? html`<div class="saves"><label class="small"><input class="box" type="checkbox" name="saves" value="${path}"${saves && html` checked`}><span>${words.saves}</span></label></div>` : saves && html`<input type="hidden" name="saves" value="${path}">`}</li>`,
  )}<li class="add"><button class="text" name="do" value="browse">${PLUS}${words.another}</button></li></ul>${saved && html`<p class="note below" role="status" data-saved>${saved}</p>`}`
}

export function foldersPage(look: Look, { folders, problem }: { folders: readonly OfferedFolder[]; problem?: Problem | null }): string {
  const { title, lead, next } = look.words.folders
  const body = html`${onEnter('next')}<div class="stack">${folderList(look, folders, { asksToSave: false })}</div>
<div class="bar"><button class="button" name="do" value="next">${next}</button></div>`
  return page(look, { first: true, title, lead, problem, body: form('folders', body) })
}

export interface BrowsePage {
  at: FolderPage | null
  disks: readonly Place[]
  windows: boolean
  first: boolean
  problem?: Problem | null
  typed?: string
}

const WHOLE_SYSTEM = '/'

export function browsePage(look: Look, { at, disks, windows, first, problem, typed = '' }: BrowsePage): string {
  const words = look.words.browse
  const row = ({ name, path }: Place): Markup => html`<li class="row"><a href="/browse?folder=${encodeURIComponent(path)}" aria-label="${words.open(name)}">${FOLDER}<span>${name}</span></a>
${path !== WHOLE_SYSTEM && html`<button class="text" name="path" value="${path}" aria-label="${words.chooseNamed(name)}">${words.choose}</button>`}</li>`
  const back = html`<a class="text" href="${at ? '/browse' : '/'}">${words.back}</a>`
  const body = at
    ? html`<nav aria-label="${words.trail}"><ol class="trail"><li><a href="/browse">${words.start}</a></li>${at.trail.map(({ name, path }, index) =>
        path === '/' && at.path !== '/' ? '' : index === at.trail.length - 1 ? html`<li aria-current="page">${name}</li>` : html`<li><a href="/browse?folder=${encodeURIComponent(path)}">${name}</a></li>`,
      )}</ol></nav>
${form('browse', html`<ul class="list">${at.folders.length > 0 ? at.folders.map(row) : html`<li class="empty">${words.none}</li>`}</ul>
${at.more > 0 && html`<p class="hint">${words.more(at.more)}</p>`}<div class="bar">${back}${at.path !== WHOLE_SYSTEM && html`<button class="button" name="path" value="${at.path}">${words.here(at.trail.at(-1)!.name)}</button>`}</div>`)}`
    : html`<div class="stack">${form('browse', html`<ul class="list">${disks.map(row)}</ul>`)}</div>
<details class="below"${(typed !== '' || problem) && html` open`}><summary>${words.typed}</summary>${form(
        'browse',
        html`<div class="inline"><input class="input" name="path" value="${typed}" aria-label="${words.typed}" spellcheck="false" autocapitalize="off"><button class="button quiet">${words.take}</button></div><p class="hint">${windows ? words.typedHint.windows : words.typedHint.other}</p>`,
      )}</details>${first ? '' : html`<div class="bar">${back}</div>`}`
  return page(look, { first, title: first ? words.firstTitle : words.title, lead: first ? look.words.folders.lead : words.lead, problem, body })
}

const connectButton = ({ words: { code }, office }: Look, wish: string): Markup => html`<input type="hidden" name="office" value="${office()}"><button class="button" name="do" value="${wish}" data-meets data-busy="${code.connecting}" data-still="${code.settingUp}">${code.connect(office())}</button>`

export function accountPage(look: Look, { name, back, connects, missing }: { name: string; back: string; connects: boolean; missing?: boolean }): string {
  const { account: words, code } = look.words
  const body = form(
    'account',
    html`${missing && html`<p class="notice small" role="alert">${words.missing}</p>`}<div class="stack"><label class="field">${words.name}<input class="input" name="name" value="${name}" spellcheck="false" autocapitalize="off"></label><p class="hint">${words.nameHint}</p>
<label class="field gap">${words.password}<input class="input" type="password" name="password" autocomplete="new-password"></label><p class="hint">${words.passwordHint}</p><p class="gap"><button class="text" name="do" value="skip">${words.skip}</button></p></div>
${onEnter('next')}<div class="bar"><a href="${back}" class="text">${code.back}</a>${connects ? connectButton(look, 'next') : html`<button class="button" name="do" value="next">${words.next}</button>`}</div>`,
  )
  return page(look, { title: words.title, lead: words.lead, body })
}

export function codePage(look: Look, { code, workspace, back, problem }: { code: string; workspace: string; back: string; problem?: Problem | null }): string {
  const words = look.words.code
  const wrongCode = problem?.kind === 'code' || problem?.kind === 'code_missing'
  const wrongAddress = problem?.kind === 'address' || problem?.kind === 'not_workspace' || problem?.kind === 'unreachable'
  const host = URL.canParse(workspace) ? new URL(workspace).host : workspace
  const body = form(
    'code',
    html`<div class="stack"><label class="field">${words.label}<input class="input code" name="code" value="${code}" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" required maxlength="60" spellcheck="false" autocapitalize="characters"${wrongCode && html` aria-invalid="true"`} autofocus></label>
<details class="gap"${wrongAddress && html` open`}><summary>${words.otherWorkspace(host)}</summary><label class="field">${words.workspace}<input class="input" name="workspace" value="${workspace}" spellcheck="false" autocapitalize="off"${wrongAddress && html` aria-invalid="true"`}></label><p class="hint">${words.workspaceHint}</p></details></div>
<div class="bar"><a class="text" href="${back}">${words.back}</a>${connectButton(look, 'connect')}</div>`,
  )
  const office = look.office()
  const { title, lead } = office && !problem ? words.whose(office) : words
  return page(look, { title, lead: problem?.kind === 'code' ? undefined : lead, problem, body })
}

export interface Service {
  installed: boolean
  wholeMachine: boolean
  onMac?: OnMac
  problem: Problem | null
}

export interface Doing {
  connection: Connection
  status: Status | null
  service: Service | null
  overdue: boolean
  needsOther: boolean
}

const reported = ({ language }: Look, status: Status | null): Words | null => (status?.problem ? wordsForReported(status.problem, language) : null)

const AGAIN = html`<span data-again hidden></span>`

/** How the program is doing. The page asks for this part again and again, as long as something may still change. */
export const doing = (look: Look, now: Doing): Markup => (now.service ? arrived(look, { ...now, service: now.service }) : managed(look, now))

function arrived(look: Look, { connection, status, service, overdue, needsOther }: Doing & { service: Service }): Markup {
  const words = look.words.done
  const running = status !== null && status.state !== 'not_connected' && status.state !== 'config'
  const away = status?.state === 'away' ? look.words.manage.states.away() : null
  const fault = reported(look, status) ?? (away && { title: away.title, hint: away.lead })
  const settled = running && !away && status.reading?.waiting === 0
  const { wholeMachine, onMac } = service
  return html`<h1>${words.title(connection.organizationName)}</h1><p class="lead">${!running ? (overdue ? words.silent : words.starting) : wholeMachine ? words.service : words.servicePerson}</p>
${running && !wholeMachine && onMac && html`<p class="small gap">${words.inTerminal} <kbd>${onMac.forEverybody}</kbd></p>`}${fault && faultNotice(fault)}${closedFolders(look, status, { onMac, needsOther })}
${running && !away && progress(look, status)}${!settled && AGAIN}`
}

const closedNames = (status: Status | null): string[] => status?.folders.filter(({ problem }) => problem !== null).map(({ name }) => name) ?? []

function closedFolders({ words: { done: words }, language }: Look, status: Status | null, { onMac, needsOther }: { onMac?: OnMac; needsOther: boolean }): Markup | null {
  const closed = closedNames(status)
  if (closed.length === 0) return null
  const notice = faultNotice({ title: words.unreachable(closed), hint: onMac ? wordsFor(new Problem('volume_closed', { program: onMac.program }), language).hint : words.unreachableHint })
  return html`${notice}${needsOther && html`<p class="small gap"><a class="text" href="/account">${words.otherAccount}</a></p>`}`
}

function progress({ words: { done: words } }: Look, { reading }: Status): Markup {
  if (!reading) return html`<div class="reading"><progress></progress><p>${words.looking}</p><p>${words.readingHere}</p></div>`
  const { files, waiting } = reading
  if (files === 0) return html`<div class="reading"><p>${words.empty}</p></div>`
  if (waiting === 0) return html`<div class="reading"><p class="done-reading">${words.read(files)}</p><p>${words.readingHere}</p></div>`
  return html`<div class="reading"><progress max="${files}" value="${files - waiting}"></progress><p>${words.reading(files - waiting, files)}</p><p>${words.readingHere}</p></div>`
}

export interface DonePage extends Doing {
  /** False when somebody opened the page from another computer, where nothing can be opened for them. */
  opens: boolean
}

export function donePage(look: Look, { opens, ...now }: DonePage): string {
  const words = look.words.done
  const { connection, service, status } = now
  if (service && !service.installed && !status) {
    const { title, lead } = words.notInstalled(connection.organizationName)
    return page(look, { title, lead, problem: service.problem, body: html`<div class="bar">${form('close', html`<button class="text">${words.finish}</button>`)}${form('service', html`<button class="button" data-busy="…">${words.retry}</button>`)}</div>` })
  }
  const onward = opens ? form('onward', html`<button class="text">${words.onward}</button>`) : html`<a class="text" href="${matchingPage(connection)}" target="_blank" rel="noopener noreferrer">${words.onward}</a>`
  return frame(look, words.title(connection.organizationName), html`<main class="arrival">${MARK}<div data-later="/doing">${doing(look, now)}</div><div class="onward">${form('close', html`<button class="button">${words.finish}</button>`)}${onward}</div></main>`, null)
}

export const matchingPage = ({ workspace }: Connection): string => `${workspace}/app/organization/file-server`

function managed(look: Look, { connection, status, needsOther }: Doing): Markup {
  const words = look.words.manage
  const state = status?.state === 'connected' || status?.state === 'away' || status?.state === 'revoked' || status?.state === 'connecting' ? status.state : 'still'
  const fault = reported(look, status)
  const usual = words.states[state](connection.organizationName)
  const { title, lead } = fault ? { title: fault.title, lead: fault.hint } : usual
  const somethingToDo = !fault && state === 'connected' && closedNames(status).length > 0
  return html`<h1>${title}</h1>${!somethingToDo && html`<p class="lead">${lead}</p>`}${fault && state === 'away' && html`<p class="small gap muted">${words.keepsTrying}</p>`}
${state === 'connected' && status && html`${closedFolders(look, status, { needsOther })}${progress(look, status)}`}${state === 'still' && html`<div class="gap">${form('service', html`<button class="button" data-busy="${words.starting}">${words.start}</button>`)}</div>`}
${state === 'revoked' && html`<p class="gap"><a class="button" href="/code">${words.reconnect}</a></p>`}${AGAIN}`
}

export function renewPage(look: Look, versions: { here: string; opened: string }): string {
  const { title, lead, later, yes, working } = look.words.renew
  const body = form('renew', html`${onEnter('renew')}<div class="bar"><button class="text" name="do" value="later">${later}</button><button class="button" name="do" value="renew" data-busy="${working}">${yes}</button></div>`)
  return page(look, { title, lead: lead(versions), body })
}

export interface ManagePage extends Doing {
  folders: readonly OfferedFolder[]
  hidden: readonly string[]
  saved?: boolean
}

export function managePage(look: Look, { folders, hidden, saved, ...now }: ManagePage): string {
  const { manage: words, windowTitle } = look.words
  return frame(look, windowTitle, html`<main><div data-later="/doing">${doing(look, now)}</div>
${form(
    'folders',
    html`${onEnter('save')}<h2>${words.folders}</h2>${folderList(look, folders, { asksToSave: true, saved: saved && words.saved })}
<h2>${words.hidden}</h2><p>${hidden.length > 0 ? hidden.join(', ') : html`<span class="muted">${words.noneHidden}</span>`}</p><p><a class="text" href="/hidden">${words.changeHidden}</a></p>
<p class="settled"><a class="text" href="/looked">${words.looked}</a><a class="text" href="/disconnect">${words.disconnect}</a><a class="text" href="/remove">${words.remove}</a></p>
<div class="bar" data-changed hidden><button class="button" name="do" value="save" data-busy="…">${words.save}</button></div>`,
  )}</main>`)
}

const LEFT: ReadonlySet<Looked['did']> = new Set(['read', 'sent'])
const leaves = ({ did, files }: Looked): boolean => LEFT.has(did) || (files ?? []).length > 0

export function lookedPage(look: Look, looks: readonly Looked[]): string {
  const words = look.words.looked
  const row = ({ at, did, place, below, wording, files }: Looked): Markup => {
    const named = did === 'sent' || did === 'saved' ? [place] : (files ?? []).map((file) => `${place}/${file}`)
    const where = named.length > 0 ? named : [[place, below].filter(Boolean).join('/')]
    const how = [words.did[did === 'searched' && named.length > 0 ? 'quoted' : did], wording !== undefined && words.wording(onOneVisibleLine(wording))].filter(Boolean).join(' ')
    return html`<li class="look">${where.map((path) => html`<p>${onOneVisibleLine(path)}</p>`)}<p class="note">${words.moment(at)} · ${how}</p></li>`
  }
  const list = (some: readonly Looked[], none: string): Markup => (some.length > 0 ? html`<ul class="list">${some.map(row)}</ul>` : html`<p class="muted">${none}</p>`)
  const body = html`<h2>${words.left}</h2>${list(looks.filter(leaves), words.noneLeft)}
<h2>${words.looks}</h2><p class="note">${words.looksHint}</p>${list(looks.filter((one) => !leaves(one)), words.none)}<div class="bar"><a class="text" href="/">${words.back}</a></div>`
  return page(look, { title: words.title, lead: words.lead, body })
}

export function disconnectPage(look: Look): string {
  const words = look.words.manage
  const body = form('disconnect', html`<div class="bar"><a class="text" href="/">${words.cancel}</a><button class="button" data-busy="…">${words.disconnectYes}</button></div>`)
  return page(look, { title: words.disconnectTitle, lead: words.disconnectLead, body })
}

export function disconnectedPage(look: Look, told: boolean): string {
  const { manage: words, closed, done } = look.words
  const body = html`<p><a class="text" href="/remove">${words.remove}</a></p><div class="bar"><a class="text" href="/">${words.again}</a>${form('close', html`<button class="button">${done.finish}</button>`)}</div>`
  return page(look, { title: words.disconnected, lead: told ? closed.lead : words.disconnectedUntold, body })
}

export function removePage(look: Look): string {
  const words = look.words.manage
  const body = form('remove', html`<div class="bar"><a class="text" href="/">${words.cancel}</a><button class="button" data-busy="${words.removing}">${words.removeYes}</button></div>`)
  return page(look, { title: words.removeTitle, lead: words.removeLead, body })
}

export function removedPage(look: Look, told: boolean): string {
  const { manage: words, closed, done } = look.words
  return page(look, { title: words.removed, lead: told ? closed.lead : words.disconnectedUntold, body: html`<div class="bar">${form('close', html`<button class="button">${done.finish}</button>`)}</div>` })
}

export interface NameToHide {
  name: string
  count: number
  ticked: boolean
}

export interface NamesToHide {
  first: readonly NameToHide[]
  others: readonly NameToHide[]
  complete: boolean
}

const NAMES_SHOWN = 16
const NAMES_AT_MOST = 200

export function namesPart(look: Look, { first, others, complete }: NamesToHide): Markup {
  const words = look.words.hidden
  const list = (names: readonly NameToHide[]): Markup => html`<ul class="names">${names.map(({ name, count, ticked }) => {
    const note = count === 0 && complete && words.notFound
    return html`<li><label><input class="box" type="checkbox" name="hide" value="${name}"${ticked && html` checked`}><span>${name}${note && html`&ensp;<span class="muted small">${note}</span>`}</span></label></li>`
  })}</ul>`
  const more = others.slice(NAMES_SHOWN, NAMES_AT_MOST)
  return html`<input type="hidden" name="seen" value="yes">${first.length > 0 && list(first)}${others.length > 0 && list(others.slice(0, NAMES_SHOWN))}${more.length > 0 && html`<details class="add more"><summary>${DOWN}${words.more(more.length)}</summary>${list(more)}</details>`}${first.length + others.length === 0 && html`<p class="empty">${words.none}</p>`}${!complete && html`<p class="hint">${words.partly}</p>`}`
}

export interface HiddenPage {
  names: NamesToHide | null
  then: 'save' | 'connect' | 'next'
  typed?: string
  problem?: Problem | null
}

export function hiddenPage(look: Look, { names, then, typed = '', problem }: HiddenPage): string {
  const words = look.words.hidden
  const body = html`${onEnter('add')}<fieldset class="stack list" aria-label="${words.title}">${names ? namesPart(look, names) : html`<div data-later="/hidden/names"><p class="empty">${words.looking}</p></div>`}
<details class="add"${typed !== '' && html` open`}><summary>${PLUS}${words.another}</summary><div class="inline"><input class="input" name="name" value="${typed}" aria-label="${words.another}" spellcheck="false" autocapitalize="off"><button class="button quiet" name="do" value="add">${words.add}</button></div></details></fieldset>
<div class="bar"><a class="text" href="${then === 'save' ? '/' : '/folders'}">${words.back}</a>${then === 'connect' ? connectButton(look, 'next') : html`<button class="button" name="do" value="next">${then === 'save' ? look.words.manage.save : words.next}</button>`}</div>`
  return page(look, { title: words.title, lead: words.lead, problem, body: form('hidden', body) })
}

export const problemPage = (look: Look, problem: Problem, ends = false): string => {
  const { title, hint } = wordsFor(problem, look.language)
  const way = ends ? form('close', html`<button class="button">${look.words.done.finish}</button>`) : html`<a class="text" href="/">${look.words.browse.back}</a>`
  return page(look, { title, lead: hint, body: html`<div class="bar">${way}</div>` })
}

export const plainPage = (look: Look, title: string, lead?: string): string => page(look, { title, lead })
