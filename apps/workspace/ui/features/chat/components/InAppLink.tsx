'use client'

import type { FC, ReactNode } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { useOpenInPlace } from '@/features/documents/chat-card-parts'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'

export const InAppLink: FC<{ href: string; children: ReactNode }> = ({ href, children }) => {
  const t = useTranslations(chatCopy)
  const open = useOpenInPlace(() => toast.error(t('cards.page.documentGone')))
  return (
    <Link
      href={href}
      data-attr="answer-link-open"
      onClick={(event) => open(event, href)}
      className="text-brand duration-quick underline underline-offset-2 transition-opacity ease-out hover:opacity-80"
    >
      {children}
    </Link>
  )
}
