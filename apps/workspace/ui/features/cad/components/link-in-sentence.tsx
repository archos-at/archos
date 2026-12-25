'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { INBOX_PATH, IT_TEXT_ANCHOR } from '../lib/office'

const SLOT = '\u2063link\u2063'

/** A sentence with one of its words a link to where that word is. */
export function LinkInSentence({ say, href, label, 'data-attr': dataAttr }: { say: (slot: string) => string; href: string; label: string; 'data-attr': string }): JSX.Element {
  const [before, after = ''] = say(SLOT).split(SLOT)
  return (
    <>
      {before}
      <Link href={href} className="text-foreground underline underline-offset-4" data-attr={dataAttr}>
        {label}
      </Link>
      {after}
    </>
  )
}

/** In the sidebar the inbox is a bell without a word, so a sentence naming it links there. */
export function InboxSentence({ say }: { say: (inbox: string) => string }): JSX.Element {
  const tCollaboration = useTranslations(collaborationCopy)
  return <LinkInSentence say={say} href={INBOX_PATH} label={tCollaboration('inbox.navLabel')} data-attr="cad-inbox-link" />
}

export function ItTextSentence({ say, 'data-attr': dataAttr }: { say: (itText: string) => string; 'data-attr': string }): JSX.Element {
  const t = useTranslations(cadCopy)
  return <LinkInSentence say={say} href={`#${IT_TEXT_ANCHOR}`} label={t('install.office.itText')} data-attr={dataAttr} />
}
