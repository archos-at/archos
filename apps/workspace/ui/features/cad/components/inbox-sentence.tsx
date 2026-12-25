'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { INBOX_PATH } from '../lib/office'

const SLOT = '\u2063inbox\u2063'

/** A sentence that names the inbox, its name a link there: in the sidebar the inbox is a bell without a word. */
export function InboxSentence({ say }: { say: (inbox: string) => string }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [before, after = ''] = say(SLOT).split(SLOT)
  return (
    <>
      {before}
      <Link href={INBOX_PATH} className="text-foreground underline underline-offset-4" data-attr="cad-inbox-link">
        {t('inbox.navLabel')}
      </Link>
      {after}
    </>
  )
}
