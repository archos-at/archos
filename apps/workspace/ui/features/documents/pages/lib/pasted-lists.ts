interface PastedItem {
  readonly level: number
  readonly list: string
  readonly start: number | null
  readonly content: readonly Node[]
}

interface OpenList {
  readonly level: number
  readonly list: string
  readonly element: HTMLElement
}

const OFFICE_LIST = /mso-list:\s*(l\d+)\s+level(\d+)/i
const OFFICE_MARK = 'span[style*="mso-list:Ignore" i], span[style*="mso-list: Ignore" i]'
const OFFICE_PARAGRAPH = /\bMsoListParagraph/
const PART_OF_A_LIST = '[style*="mso-list" i], [class*="MsoListParagraph"], li[data-aria-level]'
const TYPED_MARK = /^\s*([·•o§▪–-]|\(?(?:\d+(?:\.\d+)*|[a-z]|[ivx]+)[.)])[\s\u00a0]{2,}/i
const NUMBERED = /^\(?(?:(?:\d+\.)*(\d+)[.)]?|(?:[a-z]|[ivxlcdm]+)[.)])$/i
const POINTS_A_LEVEL = 36

const styleOf = (element: Element): string => element.getAttribute('style') ?? ''
const textOf = (node: Node): string => (node.textContent ?? '').replace(/[\s\u00a0]+/g, ' ').trim()

function startOf(mark: string): number | null {
  const numbered = NUMBERED.exec(mark)
  return numbered ? Number(numbered[1] ?? 1) : null
}

function withoutTypedMark(paragraph: Element, length: number): void {
  let left = length
  const words = paragraph.ownerDocument.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  for (let node = words.nextNode(); node && left > 0; node = words.nextNode()) {
    const taken = Math.min(left, node.nodeValue?.length ?? 0)
    node.nodeValue = node.nodeValue?.slice(taken) ?? ''
    left -= taken
  }
}

const levelByIndent = (paragraph: Element): number => {
  const indent = /margin-left:\s*([\d.]+)(pt|cm|in)/i.exec(styleOf(paragraph))
  const points = Number(indent?.[1] ?? 0) * ({ pt: 1, cm: 28.35, in: 72 }[indent?.[2]?.toLowerCase() ?? 'pt'] ?? 1)
  return Math.max(1, Math.round(points / POINTS_A_LEVEL))
}

function officeItem(paragraph: Element): PastedItem | null {
  if (!['P', 'DIV', 'LI'].includes(paragraph.tagName)) return null
  const named = OFFICE_LIST.exec(styleOf(paragraph))
  const mark = paragraph.querySelector(OFFICE_MARK)
  if (named && mark) {
    const start = startOf(textOf(mark))
    mark.remove()
    return { level: Number(named[2]), list: named[1] ?? '', start, content: [paragraph] }
  }
  const typed = OFFICE_PARAGRAPH.test(paragraph.className) || named ? TYPED_MARK.exec(paragraph.textContent ?? '') : null
  if (!typed) return null
  const item = { level: named ? Number(named[2]) : levelByIndent(paragraph), list: named?.[1] ?? '', start: startOf(typed[1] ?? ''), content: [paragraph] }
  withoutTypedMark(paragraph, typed[0].length)
  return item
}

const goesOn = (element: Element): boolean => OFFICE_PARAGRAPH.test(element.className) && !OFFICE_LIST.test(styleOf(element))

function onlineItems(element: Element): PastedItem[] {
  const items = element.matches('ul, ol, .ListContainerWrapper') ? [...element.querySelectorAll('li[data-aria-level]')] : []
  if (items.some((item) => item.querySelector('li'))) return []
  return items.map((item) => ({
    level: Number(item.getAttribute('data-aria-level')),
    list: item.getAttribute('data-listid') ?? '',
    start: item.parentElement?.tagName === 'OL' ? Number(item.parentElement.getAttribute('start') ?? 1) : null,
    content: [...item.childNodes],
  }))
}

function listsOf(items: readonly PastedItem[], document: Document): HTMLElement[] {
  const roots: HTMLElement[] = []
  const open: OpenList[] = []
  for (const { level, list, start, content } of items) {
    while (open.length > 0 && (open.at(-1)?.level ?? 0) > level) open.pop()
    const tag = start === null ? 'UL' : 'OL'
    const last = open.at(-1)
    if (last?.level === level && (last.list !== list || last.element.tagName !== tag)) open.pop()
    if (open.at(-1)?.level !== level) {
      const element = document.createElement(tag)
      if (start !== null && start > 1) element.setAttribute('start', String(start))
      const holder = open.at(-1)?.element.lastElementChild
      if (holder) holder.append(element)
      else roots.push(element)
      open.push({ level, list, element })
    }
    const item = document.createElement('li')
    item.append(...content)
    open.at(-1)?.element.append(item)
  }
  return roots
}

function runsIn(holder: Element): { elements: Element[]; items: PastedItem[] }[] {
  const runs: { elements: Element[]; items: PastedItem[] }[] = []
  let run: { elements: Element[]; items: PastedItem[] } | null = null
  for (const element of [...holder.children]) {
    const item = officeItem(element)
    const items = item ? [item] : onlineItems(element)
    if (items.length > 0) {
      if (!run) runs.push((run = { elements: [], items: [] }))
      run.items.push(...items)
      run.elements.push(element)
    } else if (run && goesOn(element)) {
      const last = run.items.pop() as PastedItem
      run.items.push({ ...last, content: [...last.content, element] })
      run.elements.push(element)
    } else run = null
  }
  return runs
}

export function withListsOfOffice(body: HTMLElement): void {
  for (const heading of body.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    for (const mark of heading.querySelectorAll(OFFICE_MARK)) mark.replaceWith(`${textOf(mark)} `)
  }
  const holders = new Set([...body.querySelectorAll(PART_OF_A_LIST)].flatMap((part) => (part.closest('.ListContainerWrapper') ?? part.closest('ul, ol') ?? part).parentElement ?? []))
  for (const holder of holders) {
    for (const { elements, items } of runsIn(holder)) {
      const place = body.ownerDocument.createComment('')
      elements[0]?.before(place)
      place.replaceWith(...listsOf(items, body.ownerDocument))
      for (const element of elements) if (!element.closest('li')) element.remove()
    }
  }
}
