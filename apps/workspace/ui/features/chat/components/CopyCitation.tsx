'use client'

import { type FC, type ReactNode } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { ReceiptGlyph, ReceiptWord } from '@/components/motion/swap'
import { cn } from '@/lib/utils'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { SectionLabel } from '@/components/ui/section-label'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import {
  DropdownMenuItem,
  DropdownMenuItemText,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu'
import { CITATION_FORMATS, renderCitations, type CitationFormat } from '../lib/citation-export'
import { toTechnicalText, toQuoteList } from '../lib/source-citation'
import type { CitationRef } from '../lib/citations'
import { useCitationStyles } from '../hooks/use-citation-styles'

const copyText = async (text: string, onDone: () => void, failedMessage: string): Promise<void> => {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    onDone()
  } catch {
    toast.error(failedMessage)
  }
}

export const COPY_ACTION_CLASSES = cn(
  'inline-flex shrink-0 items-center gap-1 rounded-control px-1.5 py-0.5 text-xs font-medium',
  'text-muted-foreground hover:text-foreground pointer-coarse:min-h-11',
  PRESSABLE,
  FOCUS_RING
)

export const COPY_ICON_CLASSES = cn(
  'inline-flex size-6 shrink-0 items-center justify-center rounded-control pointer-coarse:size-11',
  'text-muted-foreground hover:bg-hover hover:text-foreground',
  PRESSABLE,
  FOCUS_RING
)

/** A copy as a glyph alone: the label is its name and its tooltip, the tick its receipt. */
export const CopyIconAction: FC<{
  copied: boolean
  icon: ReactNode
  label: string
  copiedLabel: string
  children: (face: ReactNode) => ReactNode
}> = ({ copied, icon, label, copiedLabel, children }) => {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {children(
          <ReceiptGlyph done={copied} checkClassName="size-3.5 pointer-coarse:size-4">
            {icon}
          </ReceiptGlyph>
        )}
      </TooltipTrigger>
      <TooltipContent>{copied ? copiedLabel : label}</TooltipContent>
    </Tooltip>
  )
}

export const CopyActionFace: FC<{
  copied: boolean
  icon: ReactNode
  label: string
  copiedLabel: string
}> = ({ copied, icon, label, copiedLabel }) => (
  <>
    <ReceiptGlyph done={copied} checkClassName="size-3">
      {icon}
    </ReceiptGlyph>
    <ReceiptWord done={copied} word={label} doneWord={copiedLabel} />
  </>
)

export const CopiedAnnouncement: FC<{ copied: boolean }> = ({ copied }) => {
  const t = useTranslations(chatCopy)
  return (
    <span role="status" className="sr-only">
      {copied ? t('answerSources.copied') : ''}
    </span>
  )
}

export const useSourceCitationCopy = (): ((citation: CitationRef, onCopied: () => void) => Promise<void>) => {
  const t = useTranslations(chatCopy)
  const styles = useCitationStyles()
  return (citation, onCopied) =>
    copyText(
      citation.locus?.snippet
        ? toQuoteList([citation], new Date(), styles)
        : toTechnicalText(citation, new Date(), styles),
      onCopied,
      t('answerSources.copyFailed')
    )
}

export const CitationCopyButton: FC<{
  copy: (onCopied: () => void) => Promise<void>
  icon: ReactNode
  label: string
  name: string
  iconOnly: boolean
}> = ({ copy, icon, label, name, iconOnly }) => {
  const t = useTranslations(chatCopy)
  const [copied, flashCopied] = useTransientFlag()
  const copiedLabel = t('answerSources.copied')
  const press = { type: 'button', onClick: () => void copy(flashCopied), 'aria-label': name } as const

  return (
    <>
      {iconOnly ? (
        <CopyIconAction copied={copied} icon={icon} label={label} copiedLabel={copiedLabel}>
          {(face) => (
            <button data-attr="chat-copy" {...press} className={COPY_ICON_CLASSES}>
              {face}
            </button>
          )}
        </CopyIconAction>
      ) : (
        <button data-attr="chat-copy" {...press} className={COPY_ACTION_CLASSES}>
          <CopyActionFace copied={copied} icon={icon} label={label} copiedLabel={copiedLabel} />
        </button>
      )}
      <CopiedAnnouncement copied={copied} />
    </>
  )
}

export const CopySourceCitationButton: FC<{ citation: CitationRef; iconOnly?: boolean }> = ({
  citation,
  iconOnly = false,
}) => {
  const t = useTranslations(chatCopy)
  const copySource = useSourceCitationCopy()
  return (
    <CitationCopyButton
      copy={(onCopied) => copySource(citation, onCopied)}
      icon={<Copy aria-hidden="true" className={iconOnly ? 'size-3.5 pointer-coarse:size-4' : 'size-3'} />}
      label={t('answerSources.copyCitation')}
      name={t('answerSources.copyCitationAria', { label: citation.document.title })}
      iconOnly={iconOnly}
    />
  )
}

/** Copy every source of an answer in one of the interchange formats; `copied` is the receipt. */
export const useCopyCitations = (
  citations: CitationRef[]
): { copied: boolean; copy: (format: CitationFormat) => Promise<void> } => {
  const t = useTranslations(chatCopy)
  const styles = useCitationStyles()
  const [copied, flashCopied] = useTransientFlag()

  const copy = async (format: CitationFormat): Promise<void> => {
    let text: string
    let plain = false
    try {
      text = await renderCitations(citations, format, new Date(), styles, () => {
        plain = true
      })
    } catch {
      toast.error(t('answerSources.copyFailed'))
      return
    }
    await copyText(text, flashCopied, t('answerSources.copyFailed'))
    if (plain) toast.warning(t('answerSources.copiedAsPlainList', { format: t(`answerSources.formats.${format}.label`) }))
  }

  return { copied, copy }
}

/** The „Alle Quellen kopieren als" section of a dropdown menu. */
export const CitationFormatItems: FC<{ onPick: (format: CitationFormat) => void }> = ({
  onPick,
}) => {
  const t = useTranslations(chatCopy)
  return (
    <>
      <DropdownMenuLabel>
        <SectionLabel>{t('answerSources.citeAsLabel')}</SectionLabel>
      </DropdownMenuLabel>
      {CITATION_FORMATS.map((format) => (
        <DropdownMenuItem key={format} onSelect={() => onPick(format)}>
          <DropdownMenuItemText
            title={t(`answerSources.formats.${format}.label`)}
            hint={t(`answerSources.formats.${format}.hint`)}
          />
        </DropdownMenuItem>
      ))}
    </>
  )
}
