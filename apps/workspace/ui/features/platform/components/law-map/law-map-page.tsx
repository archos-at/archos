'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Map as MapIcon } from 'lucide-react'
import { onceStill } from '@/components/motion/once-still'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { SectionCard } from '@/features/platform/components/section-card'
import { usePlatformCan } from '@/features/platform/platform-access'
import { useAuth } from '@/adapters/auth/use-auth'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { useLocale, useTranslations } from '@/i18n'
import { lawMapCopy } from '@/i18n/namespaces/law-map'
import { platformCopy } from '@/i18n/namespaces/platform'
import { lawMapOf } from '@/lib/base-knowledge/platform/law-map'
import { reviewUnitsOf } from '@/lib/base-knowledge/platform/law-map-review'
import type { ChangeRequestSummary, ChangeRequestView } from '@/lib/base-knowledge/platform/wire'
import type { SourceStatusView } from '@/lib/base-knowledge/platform/source-service'
import { countryName } from '@/lib/format'
import { usePlatformJson } from '../countries/use-platform-json'
import { QuietLinks } from './law-map-atoms'
import { ApprovalState, claimCounts, REVIEWED_AFTER_APPROVAL, ReleaseBar } from '../change-request-release'
import { isRequestId, lawMapHref } from './request-link'
import { branchesOf, LawMapOutline } from './law-map-outline'
import { scrollTravel } from '@/components/motion/reduced-motion'

const BASE = '/api/platform/knowledge/change-requests'

export function openRequestOf(requests: readonly ChangeRequestSummary[]): ChangeRequestSummary | null {
  const newest = (status: string) => requests.filter((one) => one.status === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
  return newest('submitted') ?? newest('approved') ?? newest('draft')
}

export function LawMapPage({ countryId, today = new Date().toISOString().slice(0, 10) }: { countryId: string; today?: string }): JSX.Element {
  const t = useTranslations(lawMapCopy)
  const { locale } = useLocale()
  const params = useSearchParams()
  const asked = params.get('request')
  const named = isRequestId(asked) ? asked : null
  const list = usePlatformJson<{ changeRequests: ChangeRequestSummary[] }>(`${BASE}?countryId=${countryId}&limit=200`)
  const canWrite = usePlatformCan(PLATFORM_PERMISSIONS.knowledgeWrite)
  const sources = usePlatformJson<{ sources: SourceStatusView[] }>(canWrite ? '/api/platform/knowledge/sources' : null)
  const requestId = named ?? (list.load.state === 'ready' ? openRequestOf(list.load.value.changeRequests)?.id ?? null : null)
  const request = usePlatformJson<ChangeRequestView>(requestId ? `${BASE}/${requestId}` : null)
  const loaded = request.load.state === 'ready' && request.load.value.id === requestId ? request.load.value : null
  const current = loaded && loaded.countryId === countryId ? loaded : null
  const map = useMemo(() => (current ? lawMapOf(countryId, current.revisions, current.captures) : null), [current, countryId])
  const units = useMemo(() => (map && current ? reviewUnitsOf(map, current) : []), [map, current])
  const canReview = usePlatformCan(PLATFORM_PERMISSIONS.knowledgeReview)
  const { user } = useAuth()
  const tPlatform = useTranslations(platformCopy)
  const router = useRouter()
  // A request is drawn on its own country's map: a link that names another country's lands there.
  const elsewhere = loaded && loaded.countryId !== countryId ? loaded : null
  useEffect(() => {
    if (elsewhere) router.replace(lawMapHref(elsewhere.countryId, elsewhere.id))
  }, [elsewhere, router])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [selection, setSelection] = useState<{ open: string | null; sought: boolean }>({ open: null, sought: false })
  const { open } = selection
  const setOpen = (key: string | null): void => setSelection({ open: key, sought: false })
  const toggle = (id: string) => setExpanded((now) => (now.has(id) ? new Set([...now].filter((one) => one !== id)) : new Set([...now, id])))
  useEffect(() => {
    const outline = document.querySelector('[data-testid="law-map-outline"]')
    if (!selection.sought || !outline) return
    return onceStill(outline, () => document.getElementById(`row-${selection.open}`)?.scrollIntoView({ block: 'center', behavior: scrollTravel() }))
  }, [selection])

  const countryHref = `/app/platform/countries/${countryId.toLowerCase()}`
  const name = countryName(countryId, locale)
  const header = (subtitle?: string) => <PageHeader crumb={<Link href={countryHref} className="hover:underline">{name}</Link>} title={t('title')} subtitle={subtitle} />

  if (!named && list.load.state === 'ready' && !requestId) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <EmptyState icon={MapIcon} title={t('title')} description={t('noRequest')} />
      </div>
    )
  }
  if (!map || !current) {
    const failed = request.load.state === 'error' || list.load.state === 'error'
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <SectionCard loading={!failed} error={failed} onRetry={failed ? (list.load.state === 'error' ? list.reload : request.reload) : undefined} />
      </div>
    )
  }

  const view = current
  const waiting = units.filter((unit) => unit.review === 'open')
  const reviewable = view.status === 'submitted' || (view.secondReview?.state === 'due' && REVIEWED_AFTER_APPROVAL.includes(view.status))
  const goTo = (key: string): void => {
    const unit = units.find((one) => one.key === key)
    if (!unit) return
    setExpanded((now) => new Set([...now, ...branchesOf(map, unit)]))
    setSelection({ open: key, sought: true })
  }
  const counts = claimCounts(view)
  const authored = Boolean(user?.id) && view.revisions.some((revision) => revision.createdBy === user?.id)
  const confirm = {
    requestId: view.id,
    open: reviewable && !(view.status !== 'submitted' && authored),
    canReview,
    authored,
    captures: new Map(view.captures.map((capture) => [capture.captureId, capture])),
    onDone: (advance: boolean) => {
      request.reload()
      if (!advance) return
      const next = waiting.find((unit) => unit.key !== open)
      if (next) goTo(next.key)
      else setOpen(null)
    },
  }
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4" data-testid="law-map">
      {header(`${t('request', { title: view.title })} · ${tPlatform(`countryKnowledge.status.${view.status}`)}`)}
      {asked && !named ? <p className="text-warning text-sm">{t('badRequestLink')}</p> : null}
      <p className="text-muted-foreground text-sm tabular-nums" data-testid="law-map-progress">
        {t('progress', { checked: counts.checked, total: counts.total })}
        {counts.wrong > 0 ? ` · ${t('wrongEntries', { count: counts.wrong })}` : ''}
      </p>
      <ApprovalState view={view} />
      {list.load.state === 'ready' ? (
        <QuietLinks
          links={list.load.value.changeRequests
            .filter((one) => one.id !== view.id && ['draft', 'submitted', 'approved'].includes(one.status))
            .map((one) => ({ href: lawMapHref(countryId, one.id), label: t('otherRequest', { title: one.title }) }))}
        />
      ) : null}
      {reviewable && canReview && waiting.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button size="sm" variant="secondary" onClick={() => goTo(waiting[0]?.key ?? '')} data-testid="next-to-confirm">
            {t('toConfirm', { count: waiting.length })}
          </Button>
        </div>
      ) : null}
      {reviewable && canReview && waiting.length === 0 ? (
        <p className="text-sm">{view.sourcesUnchecked ? t('sourcesUnchecked') : view.status === 'submitted' ? t('allConfirmed') : t('allConfirmedSecond')}</p>
      ) : null}
      {/* What comes after the verdicts: approve, publish, roll back, the second review. */}
      <ReleaseBar view={view} canManage={canReview} onChanged={request.reload} className="justify-start" />
      {units.length === 0 ? (
        <EmptyState icon={MapIcon} title={t('title')} description={t('empty')} />
      ) : (
        <LawMapOutline
          map={map}
          units={new Map(units.map((unit) => [unit.key, unit]))}
          confirm={confirm}
          texts={{
            requestId: view.id,
            countryId: view.countryId,
            byRecord: new Map((view.texts ?? []).map((one) => [one.recordId, one])),
            canAttach: canWrite && view.status === 'draft',
            onAttached: request.reload,
          }}
          add={
            canWrite && sources.load.state === 'ready'
              ? {
                  countryId,
                  sources: sources.load.value.sources.filter((source) => source.countryId === countryId),
                  onAdded: () => {
                    setOpen(null)
                    list.reload()
                    request.reload()
                  },
                }
              : null
          } today={today} rootName={name} expanded={expanded} toggle={toggle} open={open} setOpen={setOpen} />
      )}
    </div>
  )
}
