import { mediaTypeOf } from '@/lib/documents/preview-types'

const FRAME_ID = 'document-print-frame'

const PICTURE_PAGE =
  '<!doctype html><style>@page{margin:10mm}body{margin:0}img{display:block;margin:auto;max-width:100%;max-height:100svh}</style>'

/** Phones and tablets print from their own viewer, which a frame inside a page cannot reach. */
const printsFromATab = (): boolean => window.matchMedia?.('(pointer: coarse)').matches || navigator.pdfViewerEnabled === false

let release: (() => void) | null = null

function shownInAFrame(blob: Blob): Promise<HTMLIFrameElement> {
  release?.()
  const url = URL.createObjectURL(blob)
  const frame = document.createElement('iframe')
  frame.id = FRAME_ID
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;inset:auto 0 0 auto;width:0;height:0;border:0;visibility:hidden'
  release = () => {
    frame.remove()
    URL.revokeObjectURL(url)
  }
  return new Promise((resolve, reject) => {
    frame.addEventListener('load', () => resolve(frame), { once: true })
    frame.addEventListener('error', () => reject(new Error('The print frame did not load')), { once: true })
    if (mediaTypeOf(blob.type).startsWith('image/')) frame.srcdoc = `${PICTURE_PAGE}<img src="${url}" alt="">`
    else frame.src = url
    document.body.append(frame)
  })
}

/** Opens the browser's print dialog for a file. The frame stays until the next print, because the dialog reads from it. */
export async function printFile(href: string): Promise<boolean> {
  if (printsFromATab()) {
    window.open(href, '_blank', 'noopener')
    return true
  }
  try {
    const response = await fetch(href)
    if (!response.ok) return false
    const frame = await shownInAFrame(await response.blob())
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    return true
  } catch {
    return false
  }
}
