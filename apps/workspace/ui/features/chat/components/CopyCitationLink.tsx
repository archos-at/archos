'use client'

import { type FC, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { citationShareUrl, type CitationRef } from '../lib/citations'
import { COPY_ACTION_CLASSES, COPY_ICON_CLASSES, CopiedAnnouncement, CopyActionFace, CopyIconAction } from './CopyCitation'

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
  const [copied, flashCopied] = useTransientFlag()

  const handleCopy = (): Promise<void> => copyLink(citation, flashCopied)

  const name = t('citationPeek.copyLinkAria', { label: citation.document.title })

  if (iconOnly) {
    return (
      <>
        <CopyIconAction
          copied={copied}
          icon={icon}
          label={t('citationPeek.copyLink')}
          copiedLabel={t('answerSources.copied')}
        >
          {(face) => (
            <button data-attr="chat-copy" type="button" onClick={() => void handleCopy()} aria-label={name} className={COPY_ICON_CLASSES}>
              {face}
            </button>
          )}
        </CopyIconAction>
        <CopiedAnnouncement copied={copied} />
      </>
    )
  }

  return (
    <>
      <button data-attr="chat-copy"
        type="button"
        onClick={() => void handleCopy()}
        aria-label={name}
        className={COPY_ACTION_CLASSES}
      >
        <CopyActionFace
          copied={copied}
          icon={icon}
          label={t('citationPeek.copyLink')}
          copiedLabel={t('answerSources.copied')}
        />
      </button>
      <CopiedAnnouncement copied={copied} />
    </>
  )
}
