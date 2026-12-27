import { calloutHead } from '@/lib/pages/callout-tone'
import { documentIdIn } from './page-elements'
import { withinWorkspace } from './citation-place'

const TYPED_BOX = /^\s*(?:\[([ xX]?)\]|([☐☑☒]))[\s\u00a0]+/
const LEADS_NOWHERE = /^(?:#|file:|about:|cid:)/i
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, hr, details, aside, figure, section, article'

function pageElement(document: Document, name: string, attributes: Record<string, unknown>, content: readonly Node[]): HTMLElement {
  const element = document.createElement(name === 'documentLink' || name === 'inlineMath' ? 'span' : 'div')
  element.setAttribute('data-page-element', name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(`data-${key}`, JSON.stringify(value))
  element.append(...content)
  return element
}

const firstWords = (element: Element): Text | null => {
  const words = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let node = words.nextNode(); node; node = words.nextNode()) if (node.nodeValue?.trim()) return node as Text
  return null
}

function taken(element: Element, pattern: RegExp): RegExpExecArray | null {
  const words = firstWords(element)
  const found = words && pattern.exec(words.data)
  if (found) words.data = words.data.slice(found[0].length)
  return found
}

function callouts(body: HTMLElement): void {
  for (const box of body.querySelectorAll('aside')) {
    const words = firstWords(box)
    const drawn = [...box.querySelectorAll('img')].find((image) => !words || image.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING)
    const sign = calloutHead(drawn ? `![](${drawn.getAttribute('src') ?? ''})` : (words?.data ?? ''))
    if (drawn && sign.rest === '') drawn.remove()
    else if (words && !drawn) words.data = sign.rest.trimStart()
    box.replaceWith(pageElement(body.ownerDocument, 'callout', { tone: sign.tone, icon: sign.icon }, [...box.childNodes]))
  }
}

function toggles(body: HTMLElement): void {
  for (const details of [...body.querySelectorAll('details')].reverse()) {
    const summary = [...details.children].find(({ tagName }) => tagName === 'SUMMARY')
    const rest = [...details.childNodes].filter((node) => node !== summary)
    const heading = summary?.querySelector('h1, h2, h3, h4, h5, h6')
    const level = heading?.matches('h1, h2, h3') ? heading.tagName.slice(1) : null
    const line = pageElement(body.ownerDocument, 'toggleSummary', {}, [...((heading ?? summary)?.childNodes ?? [])])
    details.replaceWith(pageElement(body.ownerDocument, 'toggle', { level }, [line, ...rest]))
  }
}

function tickIn(item: Element): boolean | null {
  const box = item.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]')
  if (box) {
    box.remove()
    return box.hasAttribute('checked')
  }
  if (item.getAttribute('role') === 'checkbox') {
    item.querySelector(':scope > img')?.remove()
    return item.getAttribute('aria-checked') === 'true'
  }
  const typed = taken(item, TYPED_BOX)
  return typed && (/[xX]/.test(typed[1] ?? '') || typed[2] === '☑' || typed[2] === '☒')
}

function tasks(body: HTMLElement): void {
  for (const list of body.querySelectorAll('ul:not([data-type=taskList])')) {
    const items = [...list.children].filter(({ tagName }) => tagName === 'LI')
    const ticks = items.map(tickIn)
    if (ticks.every((tick) => tick === null)) continue
    let run: Element | null = null
    for (const [at, item] of items.entries()) {
      const tick = ticks[at] ?? null
      const kind = tick === null ? 'points' : 'taskList'
      if (tick !== null) {
        item.setAttribute('data-type', 'taskItem')
        item.setAttribute('data-checked', String(tick))
      }
      if (run?.getAttribute('data-type') !== kind) {
        run = body.ownerDocument.createElement('ul')
        run.setAttribute('data-type', kind)
        list.before(run)
      }
      run.append(...(item.nextElementSibling?.matches('ul, ol') ? [item, item.nextElementSibling] : [item]))
    }
    if (list.children.length === 0) list.remove()
  }
}

function formulas(body: HTMLElement): void {
  for (const formula of body.querySelectorAll('.katex')) {
    const value = formula.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim()
    const block = formula.closest('.katex-display')
    if (value && block) block.replaceWith(pageElement(body.ownerDocument, 'source', { value: `$$\n${value}\n$$` }, []))
    else if (value) formula.replaceWith(pageElement(body.ownerDocument, 'inlineMath', { value }, []))
  }
}

function linksOfOurs(body: HTMLElement, origin: string): void {
  for (const link of body.querySelectorAll('a[href]')) {
    const href = withinWorkspace(link.getAttribute('href') ?? '', origin)
    if (documentIdIn(href) && link.textContent?.trim()) link.replaceWith(pageElement(body.ownerDocument, 'documentLink', { href, label: link.textContent.trim() }, []))
    else if (LEADS_NOWHERE.test(href)) link.replaceWith(...link.childNodes)
    else link.setAttribute('href', href)
  }
}

const NOT_CONTENT = 'svg, select, textarea, [hidden], [style*="display:none" i], [style*="display: none" i], .Apple-interchange-newline, .EOP, colgroup'

function withoutWhatIsNotContent(body: HTMLElement): void {
  for (const element of body.querySelectorAll(NOT_CONTENT)) element.remove()
  for (const button of body.querySelectorAll('button')) if (!button.closest('h1, h2, h3, h4, h5, h6, summary')) button.remove()
  for (const cell of body.querySelectorAll('td, th')) cell.removeAttribute('width')
  for (const wrapper of body.querySelectorAll('b[style*="font-weight:normal" i]')) wrapper.replaceWith(...wrapper.childNodes)
  for (const line of body.querySelectorAll('p')) if (line.textContent === '\u00a0' && !line.querySelector('img')) line.textContent = ''
  for (const code of body.querySelectorAll('pre')) {
    const end = [...code.childNodes].at(-1)
    if (end?.textContent?.endsWith('\n')) end.textContent = end.textContent.slice(0, -1)
  }
  for (const line of body.querySelectorAll('br')) {
    const isBetweenBlocks = [line.previousElementSibling, line.nextElementSibling].some((beside) => beside?.matches(BLOCKS)) && !line.closest('p, h1, h2, h3, h4, h5, h6, pre')
    if (isBetweenBlocks && line.nextSibling) line.replaceWith(body.ownerDocument.createElement('p'))
    else if (isBetweenBlocks) line.remove()
  }
}

export function withoutFrames(body: HTMLElement): void {
  for (const table of [...body.querySelectorAll('table')].reverse()) {
    const [only, ...others] = [...table.querySelectorAll('td, th')].filter((cell) => cell.closest('table') === table)
    if (!only || others.length > 0) continue
    const inside = body.ownerDocument.createElement('div')
    inside.append(...only.childNodes)
    table.replaceWith(inside)
  }
}

export function withElementsOfPage(body: HTMLElement, origin: string): void {
  withoutWhatIsNotContent(body)
  formulas(body)
  callouts(body)
  toggles(body)
  tasks(body)
  linksOfOurs(body, origin)
}
