'use client'

import { type FC, useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { decideOfficeConvention, getOfficeConventions } from '@/adapters/api/office-conventions-client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { tagLabel } from '@/lib/documents/tag-vocabulary'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type {
  ConventionLine,
  ConventionLineView,
  OfficeConventionsView,
} from '@/lib/office-conventions/office-conventions-wire'

type Translate = ReturnType<typeof useTranslations>

export function conventionSentence(
  t: Translate,
  line: ConventionLine,
  labelOf: (tag: string) => string = (tag) => tag
): string {
  switch (line.kind) {
    case 'filing':
      return t('officeConventions.line.filing', { docType: labelOf(line.docType), path: line.path })
    case 'folder':
      return t('officeConventions.line.folder', { path: line.path })
    case 'document_number':
      return t('officeConventions.line.documentNumber', { shape: line.shape })
    case 'revision_style':
      return t(`officeConventions.line.revisionStyle.${line.style}`)
    case 'file_date':
      return t('officeConventions.line.fileDate', { format: line.format })
  }
}

interface LineRowProps {
  view: ConventionLineView
  busy: boolean
  onDecide: (lineKey: string, decision: 'confirmed' | 'declined' | 'undecided') => void
}

const LineRow: FC<LineRowProps> = ({ view, busy, onDecide }) => {
  const t = useTranslations(organizationCopy)
  const tFiles = useTranslations(filesCopy)
  const { line, decision } = view
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4" data-testid="office-convention-line">
      <div className="min-w-0 flex-1">
        <p className={decision === 'declined' ? 'text-sm text-muted-foreground line-through' : 'text-sm'}>
          {conventionSentence(t, line, (tag) => tagLabel(tag, tFiles))}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {view.counted
            ? t('officeConventions.support', { projects: line.projects, of: line.of })
            : t('officeConventions.supportWhenConfirmed', { projects: line.projects, of: line.of })}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {decision === 'confirmed' && <Badge variant="success" className="arrives">{t('officeConventions.confirmed')}</Badge>}
        {decision === 'declined' && <Badge variant="secondary" className="arrives">{t('officeConventions.declined')}</Badge>}
        {decision === null ? (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide(line.key, 'confirmed')} data-attr="office-convention-confirm">
              {t('officeConventions.confirm')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(line.key, 'declined')} data-attr="office-convention-decline">
              {t('officeConventions.decline')}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(line.key, 'undecided')} data-attr="office-convention-undo">
            {t('officeConventions.undo')}
          </Button>
        )}
      </div>
    </li>
  )
}

export const OfficeConventionsCard: FC<{ initial?: OfficeConventionsView }> = ({ initial }) => {
  const t = useTranslations(organizationCopy)
  const [view, setView] = useState<OfficeConventionsView | null>(initial ?? null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const known = initial !== undefined
  useEffect(() => {
    if (known) return
    let cancelled = false
    getOfficeConventions()
      .then((body) => {
        if (!cancelled) setView(body)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [known])

  const decide = useCallback(
    async (lineKey: string, decision: 'confirmed' | 'declined' | 'undecided') => {
      setBusy(true)
      try {
        setView(await decideOfficeConvention(lineKey, decision))
      } catch {
        toast.error(t('officeConventions.saveError'))
      } finally {
        setBusy(false)
      }
    },
    [t]
  )

  if (failed) return <EmptyState variant="bare" title={t('officeConventions.loadError')} />
  if (!view) return <Skeleton className="h-24 w-full" />
  if (view.lines.length === 0) {
    return (
      <EmptyState
        variant="bare"
        title={view.enabled ? t('officeConventions.empty') : t('officeConventions.off')}
      />
    )
  }
  return (
    <ul className={cn('divide-y divide-border', !known && 'arrives')}>
      {view.lines.map((entry) => (
        <LineRow key={entry.line.key} view={entry} busy={busy} onDecide={(key, d) => void decide(key, d)} />
      ))}
    </ul>
  )
}
