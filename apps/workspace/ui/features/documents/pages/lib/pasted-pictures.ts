import { isPageIcon } from '@/lib/pages/page-icon'
import { isPictureType } from '@/lib/pages/page-pictures'
import { withinWorkspace } from './citation-place'

const SAME_ORIGIN_IMAGE = /^\/(?![/\\])/
const WRITTEN_OUT = /^data:([a-z/+.-]+);base64,([\sa-z0-9+/=]+)$/i
const WAITING = 'pasted:'

export interface PastedPictures {
  readonly files: readonly File[]
  readonly leftOut: number
}

export const waitingFile = (src: unknown): number | null => (typeof src === 'string' && src.startsWith(WAITING) ? Number(src.slice(WAITING.length)) : null)

function fileOf(src: string): File | null {
  const [, type, data] = WRITTEN_OUT.exec(src) ?? []
  if (!type || !data || !isPictureType(type)) return null
  const bytes = Uint8Array.from(atob(data.replace(/\s+/g, '')), (char) => char.charCodeAt(0))
  return new File([bytes], `image.${type.slice(type.indexOf('/') + 1)}`, { type })
}

const isTracker = (image: Element): boolean => ['width', 'height'].some((side) => ['0', '1'].includes(image.getAttribute(side) ?? ''))

const wordsAfter = (image: Element, line: Element): string => {
  const rest = image.ownerDocument.createRange()
  rest.setStartAfter(image)
  rest.setEnd(line, line.childNodes.length)
  return rest.toString().trim()
}

function besideTheirLines(body: HTMLElement): void {
  for (const image of [...body.querySelectorAll('p img')].reverse()) {
    const line = image.closest('p')
    if (!line || wordsAfter(image, line) !== '') continue
    line.after(image)
    if (line.textContent?.trim() === '' && !line.querySelector('img')) line.remove()
  }
}

export function sortedPictures(body: HTMLElement, origin: string): PastedPictures {
  const files: File[] = []
  let leftOut = 0
  for (const image of body.querySelectorAll('img')) {
    const src = withinWorkspace(image.getAttribute('src') ?? '', origin)
    const alt = image.getAttribute('alt') ?? ''
    const file = fileOf(src)
    if (SAME_ORIGIN_IMAGE.test(src)) image.setAttribute('src', src)
    else if (file) image.setAttribute('src', `${WAITING}${files.push(file) - 1}`)
    else if (isPageIcon(alt)) image.replaceWith(alt)
    else {
      if (src !== '' && !isTracker(image)) leftOut += 1
      image.remove()
    }
  }
  for (const image of [...body.querySelectorAll('table img')].reverse()) {
    const tables = [...body.querySelectorAll('table')].filter((table) => table.contains(image))
    tables[0]?.after(image)
  }
  besideTheirLines(body)
  return { files, leftOut }
}

export function holdsWords(html: string): boolean {
  const pasted = new DOMParser().parseFromString(html, 'text/html')
  for (const element of pasted.querySelectorAll('style, script, title')) element.remove()
  return (pasted.body.textContent ?? '').trim() !== ''
}
