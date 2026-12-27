import { clip } from './cell'

export const PAGE_CHARS = 20_000
export const LIMITED_PAGE_CHARS = 50_000
export const OUTSIDE_PAGE_CHARS = 40_000

export interface Section {
  readonly lead?: string
  readonly blocks: readonly string[]
}

export interface Answer {
  readonly head: readonly string[]
  readonly sections: readonly Section[]
  readonly notes?: readonly string[]
  readonly calls?: readonly string[]
}

export interface Paging {
  readonly limit: number
  readonly page: number
  readonly again: (page: number) => string | null
  readonly rest?: string
}

const NOT_AGAIN = 'The rest of this answer is not shown: the same call would run the change again.'

const MAX_CALLS = 3

const QUOTE_MARK = '> '

function pieces(block: string, room: number): string[] {
  if (block.length <= room) return [block]
  const parts: string[] = []
  let held = ''
  for (const line of block.split('\n')) {
    const joined = held === '' ? line : `${held}\n${line}`
    if (joined.length <= room) {
      held = joined
      continue
    }
    if (held !== '') parts.push(held)
    const mark = line.startsWith(QUOTE_MARK) ? QUOTE_MARK : ''
    held = line
    while (held.length > room) {
      parts.push(held.slice(0, room))
      held = `${mark}${held.slice(room)}`
    }
  }
  return held === '' ? parts : [...parts, held]
}

function packed(sections: readonly Section[], room: number): string[] {
  const pages: string[] = []
  let held = ''
  for (const { lead: whole, blocks } of sections) {
    const lead = whole === undefined ? undefined : clip(whole, Math.floor(room / 2))
    let led = false
    for (const block of blocks.flatMap((each) => pieces(each, room - (lead?.length ?? 0) - 2))) {
      const opening = lead === undefined ? block : `${lead}\n${block}`
      const next = held === '' ? opening : led ? `${held}\n${block}` : `${held}\n\n${opening}`
      if (held !== '' && next.length > room) {
        pages.push(held)
        held = opening
      } else held = next
      led = true
    }
  }
  return held === '' && pages.length > 0 ? pages : [...pages, held]
}

export function layOut(answer: Answer, paging: Paging): string {
  const head = answer.head.join('\n')
  const rest = paging.rest ?? NOT_AGAIN
  const notes = (answer.notes ?? []).join('\n')
  const calls = (answer.calls ?? []).slice(0, MAX_CALLS).join('\n')
  const join = (parts: readonly string[]) => parts.filter((part) => part !== '').join('\n\n')
  const around = join([head, notes, calls, `Page 99 of 99 of this answer.\nMore: ${paging.again(99) ?? rest}`]).length + 8
  const pages = packed(answer.sections, Math.max(1_000, paging.limit - around))
  if (paging.page > pages.length) return `This answer has ${pages.length === 1 ? 'one page' : `${pages.length} pages`}, so there is no page ${paging.page}.`
  const body = pages[paging.page - 1] as string
  if (paging.page === pages.length) {
    const where = pages.length > 1 ? `Page ${paging.page} of ${pages.length} of this answer.` : ''
    return join([head, body, [where, notes].filter(Boolean).join('\n'), calls])
  }
  const again = paging.again(paging.page + 1)
  const where = [`Page ${paging.page} of ${pages.length} of this answer.`, notes].filter(Boolean).join('\n')
  return again === null ? join([head, body, where, rest, calls]) : join([head, body, where, `More: ${again}`])
}
