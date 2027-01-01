'use client'

import { useId, useMemo, useState, type JSX, type Ref } from 'react'
import { PresentRows } from '@/components/motion/presence-list'
import { NewMark } from '@/components/ui/filing-chip'
import {
  SuggestionActions,
  SuggestionButton,
  SuggestionNote,
  SuggestionPanel,
  SuggestionPanelHeader,
  SuggestionPanelLine,
  SuggestionPanelSubject,
} from '@/components/ui/suggestion-panel'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { filingBarEntries, type FilingFolderSuggestion } from '../lib/filing-suggestions'
import { leftFilesBehind, useFilingDecision, useFilingSuggestionsContext, useLightWhile } from './filing-suggestion'

export function FilingBar({
  entries,
  onSettled,
  showNames = false,
  className,
}: {
  entries: readonly FilingFolderSuggestion[]
  onSettled: () => void
  showNames?: boolean
  className?: string
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const headingId = useId()
  if (entries.length === 0) return null
  const total = entries.reduce((sum, entry) => sum + entry.suggestion.fileCount, 0)
  return (
    <SuggestionPanel aria-labelledby={headingId} className={className} data-testid="filing-bar">
      <SuggestionPanelHeader id={headingId}>
        {t('filing.barHeading', { count: total })}
      </SuggestionPanelHeader>
      <PresentRows>
        {entries.map((entry) => (
          <FilingBarLine key={entry.suggestion.proposalId} entry={entry} onSettled={onSettled} showNames={showNames} />
        ))}
      </PresentRows>
    </SuggestionPanel>
  )
}

function FilingBarLine({
  entry: { suggestion, documents },
  onSettled,
  showNames,
  ref,
}: {
  entry: FilingFolderSuggestion
  onSettled: () => void
  showNames: boolean
  ref?: Ref<HTMLDivElement>
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const decision = useFilingDecision(suggestion, onSettled)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const ids = useMemo(() => documents.map((document) => document.id), [documents])
  const active = (hovered || focused) && decision.outcome === null
  useLightWhile(active, ids)
  const names = documents.map((document) => document.name).join(', ')

  return (
    <div ref={ref}>
      <SuggestionPanelLine
        active={active}
        data-testid="filing-bar-line"
        data-status={decision.status}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
        }}
      >
        <SuggestionPanelSubject
          name={suggestion.folder}
          mark={suggestion.isNew ? <NewMark>{t('filing.new')}</NewMark> : undefined}
          count={t('filing.fileCount', { count: suggestion.fileCount })}
          detail={showNames ? names : undefined}
          detailTitle={names}
        />
        <SuggestionActions>
          {decision.outcome ? (
            <SuggestionNote
              tone={leftFilesBehind(decision.status) ? 'error' : 'default'}
              className="animate-text-lands"
              title={decision.failure ?? undefined}
              data-testid="filing-outcome"
            >
              {decision.outcome}
            </SuggestionNote>
          ) : decision.mayDecide ? (
            <>
              {decision.error && <SuggestionNote tone="error">{decision.error}</SuggestionNote>}
              <SuggestionButton
                variant="secondary"
                loading={decision.busy?.action === 'dismiss'}
                aria-disabled={decision.busy !== null}
                onClick={decision.dismiss}
                data-testid="filing-bar-dismiss"
              >
                {t('filing.keep')}
              </SuggestionButton>
              <SuggestionButton
                variant="secondary"
                loading={decision.busy?.action === 'apply'}
                aria-disabled={decision.busy !== null}
                onClick={decision.apply}
                data-testid="filing-bar-apply"
                data-attr="files-filing-move"
              >
                {suggestion.isNew ? t('filing.createAndMove') : t('filing.move')}
              </SuggestionButton>
            </>
          ) : (
            <SuggestionNote>{t('filing.readOnly')}</SuggestionNote>
          )}
        </SuggestionActions>
      </SuggestionPanelLine>
    </div>
  )
}

/** Counts the listings shown: another one's bar is simply there, and the one before it simply gone. */
function useListingNumber(documentKey: string): number {
  const [shown, setShown] = useState({ documentKey, listing: 0 })
  if (shown.documentKey !== documentKey) {
    const before = new Set(shown.documentKey.split('\u0000'))
    const another = !documentKey.split('\u0000').some((id) => before.has(id))
    setShown({ documentKey, listing: shown.listing + (another ? 1 : 0) })
  }
  return shown.listing
}

export function FilingViewBar({
  documentIds,
  minFiles = 2,
  className,
}: {
  documentIds: readonly string[]
  minFiles?: number
  className?: string
}): JSX.Element | null {
  const context = useFilingSuggestionsContext()
  const byFolder = context?.byFolder
  const key = documentIds.join('\u0000')
  const listing = useListingNumber(key)
  const entries = useMemo(
    () => (byFolder ? filingBarEntries(byFolder, key === '' ? [] : key.split('\u0000'), minFiles) : []),
    [byFolder, key, minFiles]
  )
  return context && entries.length > 0 ? (
    <div key={listing} className={className}>
      <FilingBar entries={entries} onSettled={context.onSettled} />
    </div>
  ) : null
}
