'use client'

import { type FC, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { citationShareUrl, type CitationRef } from '../lib/citations'
import { CitationCopyButton } from './CopyCitation'

/** Copies a link that opens this chat at the source and its passage; `onCopied` is the receipt. */
export const useCitationLinkCopy = (): ((citation: CitationRef, onCopied: () => void) => Promise<void>) => {
  const t = useTranslations(chatCopy)
  return async (citation, onCopied) => {
    const url = citationShareUrl(citation, {
      origin: window.location.origin,
      pathname: window.location.pathname,
      search: window.location.search,
    })
    try {
      await navigator.clipboard.writeText(url)
      onCopied()
    } catch {
      toast.error(t('answerSources.copyFailed'))
    }
  }
}

export const CopyCitationLinkButton: FC<{ citation: CitationRef; icon?: ReactNode; iconOnly?: boolean }> = ({
  citation,
  icon,
  iconOnly = false,
}) => {
  const t = useTranslations(chatCopy)
  const copyLink = useCitationLinkCopy()
  return (
    <CitationCopyButton
      copy={(onCopied) => copyLink(citation, onCopied)}
      icon={icon}
      label={t('citationPeek.copyLink')}
      name={t('citationPeek.copyLinkAria', { label: citation.document.title })}
      iconOnly={iconOnly}
    />
  )
}
