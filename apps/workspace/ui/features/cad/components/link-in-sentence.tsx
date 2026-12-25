'use client'

import { createContext, use, type JSX, type ReactNode } from 'react'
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

type ItTextAt = 'here' | 'withAdmins' | 'nowhere'
const ItTextOnPage = createContext<ItTextAt>('here')

/** Only administrators see the text for the IT; for everyone else a sentence naming it says who does. */
export function ItTextPlace({ at, children }: { at: ItTextAt; children: ReactNode }): JSX.Element {
  return <ItTextOnPage value={at}>{children}</ItTextOnPage>
}

export function ItTextSentence({ say, 'data-attr': dataAttr }: { say: (itText: string) => string; 'data-attr': string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const at = use(ItTextOnPage)
  if (at === 'withAdmins') return <>{`${say(t('install.office.itText'))} ${t('install.office.itTextForAdmins')}`}</>
  if (at === 'nowhere') return <>{say(t('install.office.itText'))}</>
  return <LinkInSentence say={say} href={`#${IT_TEXT_ANCHOR}`} label={t('install.office.itText')} data-attr={dataAttr} />
}
