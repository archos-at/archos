'use client'

import { useRef, useState } from 'react'
import { createServerCode } from '@/adapters/api/file-server-client'
import { connectServerHref } from '@/shared/navigation/connect-server-href'

/** Safari lets a page copy only at the moment of the press, so it is promised the text before the link is made. */
async function copyWhenThere(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(await text)
  const plain = text.then((it) => new Blob([it], { type: 'text/plain' }))
  await Promise.all([plain, navigator.clipboard.write([new ClipboardItem({ 'text/plain': plain })])])
}

export type LinkCopied = 'copied' | 'not_made' | 'by_hand'

export interface InvitationLink {
  /** Shown only when it could not be copied. */
  link: string | null
  busy: boolean
  copy: () => Promise<LinkCopied>
  make: () => Promise<string | null>
}

/** One link for as long as the window is open, however often it is copied. */
export function useInvitationLink(): InvitationLink {
  const made = useRef<Promise<string> | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const once = (): Promise<string> => (made.current ??= createServerCode({ asLink: true }).then(({ code }) => connectServerHref(window.location.origin, code)))

  const make = async (): Promise<string | null> => {
    setBusy(true)
    try {
      return await once()
    } catch {
      made.current = null
      return null
    } finally {
      setBusy(false)
    }
  }

  const copy = async (): Promise<LinkCopied> => {
    const making = once()
    setBusy(true)
    try {
      await copyWhenThere(making)
      return 'copied'
    } catch {
      const text = await making.catch(() => null)
      if (text === null) {
        made.current = null
        return 'not_made'
      }
      setLink(text)
      return 'by_hand'
    } finally {
      setBusy(false)
    }
  }

  return { link, busy, copy, make }
}
