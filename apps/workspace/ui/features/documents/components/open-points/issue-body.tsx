'use client'

import { useState, type JSX } from 'react'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { MAX_ISSUE_BODY } from '@/lib/project-issues/wire'

export function IssueBody({
  body,
  busy,
  onSave,
  onDraft,
}: {
  body: string
  busy: boolean
  /** Answers whether it was saved; null for a reader who may not change it. */
  onSave: ((body: string) => Promise<boolean>) | null
  /** What is written and not saved, empty once there is nothing to lose. */
  onDraft: (text: string) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft?.trim() ?? ''

  const write = (next: string | null): void => {
    setDraft(next)
    onDraft(next !== null && next.trim() !== body ? next : '')
  }
  const save = async (): Promise<void> => {
    if (!onSave || text === '' || busy) return
    if (text === body || (await onSave(text))) write(null)
  }

  if (draft === null) {
    return (
      <div className="flex min-w-0 items-start gap-2">
        <p className="text-foreground min-w-0 flex-1 text-sm leading-6 whitespace-pre-line wrap-anywhere" data-testid="issue-body">
          {body}
        </p>
        {onSave && (
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground -mt-1 shrink-0" aria-label={t('openPoints.issue.editBody')} title={t('openPoints.issue.editBody')} onClick={() => write(body)} data-testid="issue-body-edit" data-attr="issue-body-edit">
            <Pencil className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
    )
  }
  return (
    <form
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Textarea
        autoFocus
        aria-label={t('openPoints.issue.fields.body')}
        value={draft}
        maxLength={MAX_ISSUE_BODY}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
          event.preventDefault()
          void save()
        }}
        data-testid="issue-body-field"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => write(null)} data-attr="issue-body-cancel">
          {t('openPoints.issue.cancelBody')}
        </Button>
        <Button type="submit" variant="secondary" size="sm" disabled={busy || text === ''} data-testid="issue-body-save" data-attr="issue-body-save">
          {t('openPoints.issue.saveBody')}
        </Button>
      </div>
    </form>
  )
}
