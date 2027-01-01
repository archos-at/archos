'use client'

import { useId, type JSX } from 'react'
import { SuggestionActions, SuggestionButton, SuggestionPanel, SuggestionPanelHeader, SuggestionPanelLine, SuggestionPanelSubject } from '@/components/ui/suggestion-panel'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { Elsewhere } from '../hooks/use-elsewhere'

export function ElsewhereBar({ groups, moving, move, leave, className }: Elsewhere & { className?: string }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const headingId = useId()
  if (groups.length === 0) return null
  return (
    <div className={className}>
      <SuggestionPanel aria-labelledby={headingId} data-testid="elsewhere-bar">
        <SuggestionPanelHeader id={headingId}>{t('elsewhere.heading', { count: groups.reduce((sum, { files }) => sum + files.length, 0) })}</SuggestionPanelHeader>
        {groups.map((group) => {
          const { project, files } = group
          const names = files.map(({ fileName }) => fileName).join(', ')
          return (
            <SuggestionPanelLine key={project.projectId} data-testid="elsewhere-line">
              <SuggestionPanelSubject name={project.projectName} count={t('filing.fileCount', { count: files.length })} detail={names} detailTitle={names} />
              <SuggestionActions>
                <SuggestionButton variant="ghost" aria-disabled={moving !== null} onClick={() => moving === null && leave(group)} data-testid="elsewhere-leave" data-attr="files-elsewhere-leave">
                  {t('elsewhere.leave')}
                </SuggestionButton>
                <SuggestionButton variant="secondary" loading={moving === project.projectId} aria-disabled={moving !== null} onClick={() => void move(group)} data-testid="elsewhere-move" data-attr="files-elsewhere-move">
                  {t('elsewhere.move')}
                </SuggestionButton>
              </SuggestionActions>
            </SuggestionPanelLine>
          )
        })}
      </SuggestionPanel>
    </div>
  )
}
