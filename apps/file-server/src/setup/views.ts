import type { Connection, SharedFolder } from '../config/config.ts'
import type { Language } from '../config/language.ts'
import { wordsFor } from '../config/problem-words.ts'
import type { Problem } from '../config/problem.ts'
import { PRODUCT_NAME } from '../config/product.ts'
import { hider } from '../folders/names.ts'
import type { Status } from '../link/status.ts'
import type { FolderPage, Place } from './disks.ts'
import type { Count, Found } from './found.ts'
import { html, Markup } from './html.ts'
import type { RepeatedName } from './repeated-names.ts'
import { STYLE } from './style.ts'
import type { SetupWords } from './words.ts'

export interface Look {
  words: SetupWords
  language: Language
  /** Lets this page's own style and script run, and nothing else. */
  nonce: string
}

const MARK = html`<svg width="22" height="22" viewBox="0 0 96 96" aria-hidden="true"><path d="M44 13.36L60 22.6L60 45.69L44 36.45L12 54.93L12 31.83ZM52 82.64L36 73.4L36 50.31L52 59.55L84 41.07L84 64.17Z"/></svg>`
const FOLDER = html`<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5a1 1 0 0 1 1-1h4l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z"/></svg>`

const SCRIPT = `document.addEventListener('submit',function(e){var b=e.submitter;if(!b||!b.dataset.busy)return;if(b.getAttribute('aria-busy')){e.preventDefault();return}b.setAttribute('aria-busy','true');b.textContent=b.dataset.busy});addEventListener('pageshow',function(e){if(e.persisted)location.reload()});var later=document.querySelector('[data-later]');if(later){var asked=new XMLHttpRequest();asked.onload=function(){if(asked.status===200)later.innerHTML=asked.responseText};asked.open('GET',later.dataset.later);asked.send()}`

interface PageParts {
  step?: 1 | 2 | 3
  title: string
  lead?: string
  problem?: Problem | null
  body: Markup
  again?: number
}

function page(look: Look, { step, title, lead, problem, body, again }: PageParts): string {
  const { words, language, nonce } = look
  const steps = step && html`<ol class="steps" aria-label="${words.stepOf(step)}">${words.steps.map((name, index) => html`<li${index + 1 === step ? html` aria-current="step"` : ''}>${name}</li>`)}</ol>`
  return html`<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
${again && html`<meta http-equiv="refresh" content="${again}">`}<title>${title} · ${words.windowTitle}</title><link rel="icon" href="data:,"><style nonce="${nonce}">${new Markup(STYLE)}</style></head>
<body><div class="page"><header class="top"><span class="brand">${MARK}${PRODUCT_NAME}</span>${steps}</header>
<main><h1>${title}</h1>${lead && html`<p class="lead">${lead}</p>`}${problem && faultNotice(problem, language)}${body}</main></div>
<script nonce="${nonce}">${new Markup(SCRIPT)}</script></body></html>`.text
}

function faultNotice(problem: Problem, language: Language): Markup {
  const { title, hint } = wordsFor(problem, language)
  return html`<div class="notice fault" role="alert"><p class="name">${title}</p><p class="small">${hint}</p></div>`
}

/** What the Enter key presses: without it that would be the first button, which removes a folder. */
const onEnter = (wish: string): Markup => html`<button name="do" value="${wish}" hidden></button>`

const form = (action: string, body: Markup): Markup => html`<form method="post" action="/${action}" autocomplete="off">${body}</form>`

function sharedList({ words }: Look, folders: readonly SharedFolder[]): Markup {
  return html`<ul class="list">${folders.map(
    ({ name, path, saves }, index) => html`<li class="shared"><div class="head"><div><p class="name">${name}</p><p class="path">${path}</p></div>
<button class="text" name="do" value="remove:${index}" aria-label="${words.folders.removeNamed(name)}">${words.folders.remove}</button></div>
<label class="check"><input type="checkbox" name="saves" value="${name}"${saves ? html` checked` : ''}><span>${words.folders.saves}<br><span class="muted">${words.folders.savesHint}</span></span></label></li>`,
  )}</ul>`
}

export function foldersPage(look: Look, { folders, problem }: { folders: readonly SharedFolder[]; problem?: Problem | null }): string {
  const { folders: words } = look.words
  const some = folders.length > 0
  const body = html`<div class="stack">${some ? sharedList(look, folders) : html`<p class="muted">${words.empty}</p>`}
<div class="actions">${some && html`<button class="button" name="do" value="next">${words.next}</button>`}<button class="button${some ? ' quiet' : ''}" name="do" value="browse">${some ? words.another : words.choose}</button></div>
${some && html`<p class="gap small muted">${words.who}</p>`}</div>`
  return page(look, { step: 1, title: words.title, lead: words.lead, problem, body: form('folders', html`${onEnter(some ? 'next' : 'browse')}${body}`) })
}

const placeRow = (look: Look, { name, path }: Place, below?: string): Markup => html`<li class="row"><a href="/browse?folder=${encodeURIComponent(path)}" aria-label="${look.words.browse.open(name)}">${FOLDER}<span>${name}${below && html`<br><span class="path">${below}</span>`}</span></a>
<button class="text" name="path" value="${path}" aria-label="${look.words.browse.chooseNamed(name)}">${look.words.browse.choose}</button></li>`

export interface BrowsePage {
  /** Null at the beginning, where the disks are. */
  at: FolderPage | null
  shared: readonly Place[]
  disks: readonly Place[]
  windows: boolean
  problem?: Problem | null
  typed?: string
  step?: 1
}

export function browsePage(look: Look, { at, shared, disks, windows, problem, typed = '', step }: BrowsePage): string {
  const words = look.words.browse
  const places = at
    ? html`<nav aria-label="${words.trail}"><ol class="trail"><li><a href="/browse">${words.start}</a></li>${at.trail.map(({ name, path }, index) =>
        path === '/' && at.path !== '/' ? '' : index === at.trail.length - 1 ? html`<li aria-current="page">${name}</li>` : html`<li><a href="/browse?folder=${encodeURIComponent(path)}">${name}</a></li>`,
      )}</ol></nav>
${form('browse', html`<ul class="list">${at.folders.length > 0 ? at.folders.map((place) => placeRow(look, place)) : html`<li class="empty">${words.none}</li>`}</ul>
${at.more > 0 && html`<p class="hint">${words.more(at.more)}</p>`}<div class="actions"><button class="button" name="path" value="${at.path}">${words.here(at.trail.at(-1)!.name)}</button><a class="button quiet" href="/">${words.back}</a></div>`)}`
    : form(
        'browse',
        html`${shared.length > 0 && html`<h2>${words.shared}</h2><ul class="list">${shared.map((place) => placeRow(look, place, place.path))}</ul>`}
<h2>${windows ? words.disks : words.places}</h2><ul class="list">${disks.map((place) => placeRow(look, place))}</ul>`,
      )
  const byHand = form(
    'browse',
    html`<label class="field gap">${words.typed}<span class="inline"><input class="input" name="path" value="${typed}" spellcheck="false" autocapitalize="off"><button class="button quiet">${words.take}</button></span></label><p class="hint">${windows ? words.typedHint.windows : words.typedHint.other}</p>`,
  )
  const body = html`${places}${at ? '' : html`<div class="stack">${byHand}</div><div class="actions"><a class="button quiet" href="/">${words.back}</a></div>`}`
  return page(look, { step, title: words.title, lead: words.lead, problem, body })
}

export function accountPage(look: Look, { name, back, missing }: { name: string; back: string; missing?: boolean }): string {
  const { account: words, code } = look.words
  const body = form(
    'account',
    html`<div class="stack">${missing && html`<p class="notice small" role="alert">${words.missing}</p>`}<label class="field gap">${words.name}<input class="input" name="name" value="${name}" spellcheck="false" autocapitalize="off"></label><p class="hint">${words.nameHint}</p>
<label class="field gap">${words.password}<input class="input" type="password" name="password" autocomplete="new-password"></label><p class="hint">${words.passwordHint}</p></div>
<div class="actions"><button class="button" name="do" value="next">${words.next}</button><button class="button quiet" name="do" value="skip">${words.skip}</button><a href="${back}" class="text">${code.back}</a></div>`,
  )
  return page(look, { step: 1, title: words.title, lead: words.lead, body })
}

export function codePage(look: Look, { code, workspace, back, problem }: { code: string; workspace: string; back: string; problem?: Problem | null }): string {
  const words = look.words.code
  const wrongCode = problem?.kind === 'code' || problem?.kind === 'code_missing'
  const wrongAddress = problem?.kind === 'address' || problem?.kind === 'not_workspace' || problem?.kind === 'unreachable'
  const host = URL.canParse(workspace) ? new URL(workspace).host : workspace
  const body = form(
    'code',
    html`<div class="stack"><label class="field">${words.label}<input class="input code" name="code" value="${code}" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" required maxlength="60" spellcheck="false" autocapitalize="characters"${wrongCode ? html` aria-invalid="true"` : ''} autofocus></label>
<details${wrongAddress ? html` open` : ''}><summary>${words.otherWorkspace(host)}</summary><label class="field">${words.workspace}<input class="input" name="workspace" value="${workspace}" spellcheck="false" autocapitalize="off"${wrongAddress ? html` aria-invalid="true"` : ''}></label><p class="hint">${words.workspaceHint}</p></details></div>
<div class="actions"><button class="button" data-busy="${words.connecting}">${words.connect}</button><a class="button quiet" href="${back}">${words.back}</a></div>`,
  )
  return page(look, { step: 2, title: words.title, lead: words.lead, problem, body })
}

export interface DonePage {
  connection: Connection
  server: string
  count: Count
  status: Status | null
  service: { installed: boolean; wholeMachine: boolean; problem: Problem | null }
  overdue: boolean
}

export function donePage(look: Look, { connection, server, count, status, service, overdue }: DonePage): string {
  const words = look.words.done
  const found = count.shared.map((folder) => foundFolder(look, folder, count.done, status))
  const running = status !== null && status.state !== 'not_connected' && status.state !== 'config'
  const away = status?.state === 'away'
  const state = away ? look.words.manage.states.away : running ? (service.wholeMachine ? words.service : words.servicePerson) : overdue ? words.silent : words.starting
  const keeps = service.installed || running
    ? html`<h2>${words.keepsRunning}</h2><p class="state ${away ? 'bad' : running ? 'good' : ''}"><span>${state}</span></p>`
    : html`<h2>${words.notInstalled}</h2>${service.problem && faultNotice(service.problem, look.language)}<div class="gap">${form('service', html`<button class="button quiet" data-busy="…">${words.retry}</button>`)}</div>`
  const body = html`<ul class="list stack">${found}</ul>${keeps}
<h2>${words.nextTitle}</h2><p>${words.next}</p>
<div class="actions">${form('close', html`<button class="button">${words.finish}</button>`)}<a class="button quiet" href="${connection.workspace}/app/organization/file-server" target="_blank" rel="noopener noreferrer">${words.openWorkspace}</a></div>`
  const settled = count.done && ((running && !away) || !service.installed)
  return page(look, { step: 3, title: words.title(connection.organizationName), lead: words.lead(server), body, again: settled ? undefined : 2 })
}

function foundFolder({ words: { done: words } }: Look, found: Found, done: boolean, status: Status | null): Markup {
  const problem = status?.folders.find(({ name }) => name === found.name)?.problem
  const files = found.files === 0 && done && found.closed === 0 && !found.cutShort ? words.nothing : null
  const counted = found.cutShort && found.files > 0 ? words.atLeast(found.files) : done || found.files > 0 ? words.files(found.files) : words.counting
  return html`<li class="shared"><div class="head count-row"><p class="name">${found.name}</p><p class="count muted">${counted}</p></div>
${problem ? html`<p class="path state bad">${words.unreachable}</p>` : html`<p class="path">${files ?? (found.folders.length > 0 && words.inside(found.folders, found.folders.length >= 5))}</p>`}
${!done && found.files > 0 && html`<p class="path">${words.counting}</p>`}${done && found.closed > 0 && html`<p class="path">${words.closed(found.closed)}</p>`}</li>`
}

export interface ManagePage {
  connection: Connection
  folders: readonly SharedFolder[]
  hidden: readonly string[]
  status: Status | null
  saved?: boolean
}

export function managePage(look: Look, { connection, folders, hidden, status, saved }: ManagePage): string {
  const { manage: words, folders: folderWords } = look.words
  const state = status?.state === 'connected' || status?.state === 'away' || status?.state === 'revoked' || status?.state === 'connecting' ? status.state : 'still'
  const mood = state === 'connected' ? 'good' : state === 'connecting' ? '' : 'bad'
  const body = html`<p class="state ${mood} stack"><span>${words.states[state]}</span></p>
${state === 'still' && html`<div class="actions">${form('service', html`<button class="button" data-busy="…">${words.start}</button>`)}</div>`}
${state === 'revoked' && html`<div class="actions"><a class="button" href="/code">${words.reconnect}</a></div>`}
<h2>${words.folders}</h2>${form(
    'folders',
    html`${onEnter('save')}${sharedList(look, folders)}${saved && html`<p class="hint" role="status">${words.saved}</p>`}<div class="actions"><button class="button" name="do" value="save" data-busy="…">${words.save}</button><button class="button quiet" name="do" value="browse">${folderWords.another}</button></div>`,
  )}
<h2>${words.hidden}</h2><p class="path">${hidden.length > 0 ? hidden.join(', ') : words.noneHidden}</p><p><a class="text" href="/hidden">${words.changeHidden}</a></p>
<div class="actions"><a class="text" href="/disconnect">${words.disconnect}</a>${state !== 'revoked' && html`<a class="text" href="/code">${words.reconnect}</a>`}</div>`
  return page(look, { title: words.title(connection.organizationName), body })
}

export function disconnectPage(look: Look): string {
  const words = look.words.manage
  const body = form('disconnect', html`<div class="actions"><button class="button" data-busy="…">${words.disconnectYes}</button><a class="button quiet" href="/">${words.cancel}</a></div>`)
  return page(look, { title: words.disconnectTitle, lead: words.disconnectLead, body })
}

export function disconnectedPage(look: Look, told: boolean): string {
  const { manage: words, closed, done } = look.words
  const body = html`<div class="actions">${form('close', html`<button class="button">${done.finish}</button>`)}<a class="button quiet" href="/">${words.again}</a></div>`
  return page(look, { title: words.disconnected, lead: told ? closed.lead : words.disconnectedUntold, body })
}

const NAMES_SHOWN = 24
const NAMES_AT_MOST = 200

export interface FoundNames {
  names: readonly RepeatedName[]
  complete: boolean
}

function nameList(names: readonly { name: string; note: string }[], checked: boolean): Markup {
  return html`<ul class="names">${names.map(({ name, note }) => html`<li><label class="check"><input type="checkbox" name="hide" value="${name}"${checked ? html` checked` : ''}><span>${name} <span class="muted">${note}</span></span></label></li>`)}</ul>`
}

export function foundNames(look: Look, { names, complete }: FoundNames, hidden: readonly string[]): Markup {
  const words = look.words.hidden
  const hides = hider(hidden)
  const rows = names.filter(({ name, projects }) => projects > 1 && !hides(name)).slice(0, NAMES_AT_MOST).map(({ name, projects }) => ({ name, note: words.inProjects(projects) }))
  const more = rows.slice(NAMES_SHOWN)
  return html`${rows.length > 0 ? nameList(rows.slice(0, NAMES_SHOWN), false) : hidden.length === 0 && html`<p class="muted">${words.none}</p>`}
${more.length > 0 && html`<details><summary>${words.more(more.length)}</summary>${nameList(more, false)}</details>`}${!complete && html`<p class="hint">${words.partly}</p>`}`
}

export interface HiddenPage {
  hidden: readonly string[]
  found: FoundNames | null
  connected: boolean
  typed?: string
  problem?: Problem | null
}

export function hiddenPage(look: Look, { hidden, found, connected, typed = '', problem }: HiddenPage): string {
  const words = look.words.hidden
  const chosen = hidden.map((name) => {
    const hides = hider([name])
    const projects = found?.names.find((other) => hides(other.name))?.projects ?? 0
    return { name, note: projects > 0 ? words.inProjects(projects) : found?.complete ? words.notFound : '' }
  })
  const body = form(
    'hidden',
    html`${onEnter('add')}<fieldset class="stack"><legend>${words.names}</legend>${chosen.length > 0 && nameList(chosen, true)}
${found ? html`<div>${foundNames(look, found, hidden)}</div>` : html`<div data-later="/hidden/names"><p class="muted small">${words.looking}</p></div>`}</fieldset>
<label class="field gap">${words.other}<span class="inline"><input class="input" name="name" value="${typed}" placeholder=" " spellcheck="false" autocapitalize="off"><button class="button quiet" name="do" value="add">${words.add}</button></span></label>
<p class="means small gap">${words.means}</p>
<div class="actions"><button class="button" name="do" value="next">${connected ? look.words.manage.save : words.next}</button><a class="button quiet" href="${connected ? '/' : '/folders'}">${words.back}</a></div>`,
  )
  return page(look, { step: connected ? undefined : 1, title: words.title, lead: words.lead, problem, body })
}

export const problemPage = (look: Look, problem: Problem): string => {
  const { title, hint } = wordsFor(problem, look.language)
  return page(look, { title, lead: hint, body: html`<div class="actions"><a class="button quiet" href="/">${look.words.browse.back}</a></div>` })
}

export const plainPage = (look: Look, title: string, lead?: string): string => page(look, { title, lead, body: html`` })
