'use client'

import { useRef, useState, type JSX } from 'react'
import { AlertTriangle, Info, Search } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { cn } from '@/lib/utils'
import type { UseSharingResult } from '../../hooks/use-sharing'
import { MAX_CANDIDATES } from '../../lib/share-rules'
import { ShareCandidateRow } from './share-candidate-row'
import { SHARE_FIELD } from './share-field'
import type { InviteList } from './use-invite-list'

interface ShareInviteSectionProps {
  list: InviteList
  loading: boolean
  error: boolean
  onRetry: () => void
  grant: UseSharingResult['grant']
}

export function ShareInviteSection({ list, loading, error, onRetry, grant }: ShareInviteSectionProps): JSX.Element {
  const { query, setQuery, rows, hasPeople } = list
  const t = useTranslations(collaborationCopy)
  const results = useRef<HTMLDivElement>(null)
  const [roomForSearch, setRoomForSearch] = useState(0)

  const search = (next: string): void => {
    if (query === '' && results.current) {
      const row = results.current.querySelector('li')?.offsetHeight ?? 0
      setRoomForSearch(results.current.offsetHeight - Math.max(0, rows.length - MAX_CANDIDATES) * row)
    }
    setQuery(next)
  }

  return (
    <section className="space-y-3">
      <SectionLabel as="h3">{t('sharing.invite.label')}</SectionLabel>
      {(loading || error || hasPeople) && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => search(event.target.value)}
            placeholder={t('sharing.invite.placeholder')}
            aria-label={t('sharing.invite.label')}
            className={cn('pl-9', SHARE_FIELD)}
          />
        </div>
      )}
      <div role="status" aria-atomic="false" className="sr-only">
        {rows.map(({ candidate, invited }) =>
          invited ? <p key={candidate.person.userId}>{t('sharing.invite.announced', { name: candidate.person.name })}</p> : null,
        )}
      </div>

      <div
        ref={results}
        className="space-y-3"
        style={{ minHeight: query === '' ? undefined : roomForSearch }}
        data-testid="share-candidates"
      >
        {loading ? (
          <div className="flex flex-col gap-4 py-2 pointer-coarse:gap-6 pointer-coarse:py-3">
            {[0, 1].map((row) => (
              <Skeleton key={row} className="h-9 w-full" />
            ))}
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" aria-hidden />
            <AlertTitle className="line-clamp-none">{t('sharing.errors.loadFailed')}</AlertTitle>
            <AlertDescription>
              <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
                {t('sharing.errors.tryAgain')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : rows.length === 0 ? (
          <p className="arrives py-2 text-sm text-muted-foreground">
            {query.trim().length > 0
              ? t('sharing.invite.noResults', { query: query.trim() })
              : t('sharing.invite.empty')}
          </p>
        ) : (
          <ul className="arrives -mx-2">
            {rows.map((row) => (
              <ShareCandidateRow key={row.candidate.person.userId} {...row} grant={grant} />
            ))}
          </ul>
        )}

        {rows.some(({ candidate }) => candidate.needsProjectAccess) && (
          <p
            data-testid="share-blocked-note"
            className="flex items-start gap-1.5 pt-0.5 text-xs leading-snug text-muted-foreground"
          >
            <Info className="mt-px size-3.5 shrink-0 opacity-70" aria-hidden />
            <span className="min-w-0">{t('sharing.invite.needsProjectAccessHint')}</span>
          </p>
        )}
      </div>
    </section>
  )
}
