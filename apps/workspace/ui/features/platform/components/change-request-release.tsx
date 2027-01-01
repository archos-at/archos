'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/adapters/auth/use-auth'
import { usePlatformCan } from '@/features/platform/platform-access'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { MIN_OVERRIDE_REASON } from '@/lib/base-knowledge/platform/wire'
import type { ChangeRequestView } from '@/lib/base-knowledge/platform/wire'
import { APPROVAL_ROLES, type ApprovalRole, type ChangeRequestStatus } from '@/lib/base-knowledge/wire/vocab'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { cn } from '@/lib/utils'

const BASE = '/api/platform/knowledge/change-requests'

export type ReleaseStep = 'approve' | 'reject' | 'preview' | 'stable' | 'rollback' | 'alone' | 'confirm' | 'dispute'

export const REVIEWED_AFTER_APPROVAL: readonly ChangeRequestStatus[] = ['approved', 'published', 'rolled_back']

export async function refusal(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: string; detail?: string; details?: { hint?: string } } | null
  return [body?.error ?? body?.detail ?? String(response.status), body?.details?.hint].filter(Boolean).join(' ')
}

const previewed = (view: ChangeRequestView): boolean => view.releases.some((move) => move.channel === 'preview' && move.action === 'publish')

export function ApprovalState({ view }: { view: ChangeRequestView }): JSX.Element | null {
  const t = useTranslations(platformCopy)
  const due = (view.secondReviewRoles ?? []).filter((role) => role.state === 'due').map((role) => t(`countryKnowledge.roles.${role.role}`))
  const parts = [
    view.approvals.some((approval) => approval.decisionSource === 'handed_over') ? t('countryKnowledge.approval.agent') : view.approval === 'single' ? t('countryKnowledge.approval.single') : null,
    due.length > 0 ? t('countryKnowledge.secondReviewDueIn', { roles: due.join(', ') }) : view.secondReview ? t(`countryKnowledge.secondReview.${view.secondReview.state}`) : null,
  ].filter((part): part is string => part !== null)
  if (parts.length === 0) return null
  return (
    <p className="text-warning text-sm" data-testid="approval-state">
      {parts.join(' · ')}
    </p>
  )
}

export function claimCounts(view: ChangeRequestView): { total: number; checked: number; wrong: number; open: number } {
  const claims = view.revisions.flatMap((revision) => revision.claims)
  const checked = claims.filter((claim) => claim.decision === 'accepted').length
  const wrong = claims.filter((claim) => claim.decision === 'rejected' || claim.decision === 'edited').length
  return { total: claims.length, checked, wrong, open: claims.length - checked - wrong }
}

export function ReleaseBar({ view, canManage, onChanged, className }: { view: ChangeRequestView; canManage: boolean; onChanged: () => void; className?: string }): JSX.Element | null {
  const t = useTranslations(platformCopy)
  const [confirming, setConfirming] = useState<ReleaseStep | null>(null)
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')
  const { user } = useAuth()
  const canApproveAlone = usePlatformCan(PLATFORM_PERMISSIONS.knowledgeApproveAlone)
  const holds: Record<ApprovalRole, boolean> = {
    domain_expert: usePlatformCan(PLATFORM_PERMISSIONS.knowledgeApproveAsDomainExpert),
    counsel: usePlatformCan(PLATFORM_PERMISSIONS.knowledgeApproveAsCounsel),
    privacy_reviewer: usePlatformCan(PLATFORM_PERMISSIONS.knowledgeApproveAsPrivacyReviewer),
  }

  const { open, wrong } = claimCounts(view)
  const secondReviewDue = view.secondReview?.state === 'due' && REVIEWED_AFTER_APPROVAL.includes(view.status)
  const disputed = view.secondReview?.state === 'disputed'
  const authored = Boolean(user?.id) && view.revisions.some((revision) => revision.createdBy === user?.id)
  const dueRoles = (view.secondReviewRoles ?? []).filter((role) => role.state === 'due').map((role) => role.role)
  const reviewRole = dueRoles.find((role) => holds[role]) ?? null
  const canReview = canManage && secondReviewDue && !authored && reviewRole !== null
  const approvalRole = view.awaiting.find((role) => holds[role]) ?? null
  const rejectRole = APPROVAL_ROLES.find((role) => holds[role]) ?? 'domain_expert'
  const offerAlone = canManage && canApproveAlone && authored && view.status === 'submitted' && wrong === 0 && approvalRole !== null && !view.sourcesUnchecked
  const rolesText = (roles: readonly ApprovalRole[]): string => roles.map((role) => t(`countryKnowledge.roles.${role}`)).join(', ')

  const primary: { step: ReleaseStep; enabled: boolean; why?: string } | null = !canManage
    ? null
    : view.status === 'submitted' && offerAlone
      ? { step: 'alone', enabled: true, why: t('countryKnowledge.why.alone') }
      : view.status === 'submitted'
        ? {
            step: 'approve',
            enabled: open === 0 && wrong === 0 && !authored && approvalRole !== null,
            why:
              wrong > 0
                ? t('countryKnowledge.why.wrong', { count: wrong })
                : authored
                  ? t(view.sourcesUnchecked ? 'countryKnowledge.why.ownUnchecked' : 'countryKnowledge.why.own')
                  : open > 0
                    ? t('countryKnowledge.why.open', { count: open })
                    : approvalRole === null
                      ? t('countryKnowledge.why.otherRole', { roles: rolesText(view.awaiting) })
                      : view.awaiting.length > 1 || approvalRole !== 'domain_expert'
                        ? t('countryKnowledge.why.inRole', { roles: rolesText(view.awaiting), role: rolesText([approvalRole]) })
                        : undefined,
          }
        : view.status === 'approved' && disputed
          ? { step: 'reject', enabled: true }
          : view.status === 'approved'
            ? { step: previewed(view) ? 'stable' : 'preview', enabled: true }
            : view.status === 'published'
              ? { step: 'rollback', enabled: true }
              : null

  const post = async (path: string, body: unknown, done: string): Promise<void> => {
    setBusy(true)
    try {
      const response = await fetch(`${BASE}/${view.id}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
      if (!response?.ok) {
        toast.error(response ? t('countryKnowledge.failed', { reason: await refusal(response) }) : t('countryKnowledge.noAnswer'))
        return
      }
      const awaiting = ((await response.json().catch(() => null)) as { awaiting?: ApprovalRole[] } | null)?.awaiting ?? []
      toast.success(awaiting.length > 0 ? t('countryKnowledge.done.awaiting', { roles: rolesText(awaiting) }) : done)
      onChanged()
    } finally {
      setBusy(false)
      setConfirming(null)
    }
  }

  const run = (step: ReleaseStep): Promise<void> => {
    if (step === 'alone') return post('decision', { decision: 'approve', role: approvalRole, override: { reason: reason.trim() } }, t('countryKnowledge.done.alone'))
    if (step === 'confirm') return post('decision', { decision: 'approve', role: reviewRole }, t('countryKnowledge.done.confirm'))
    if (step === 'dispute') return post('decision', { decision: 'reject', role: reviewRole }, t('countryKnowledge.done.dispute'))
    if (step === 'approve') return post('decision', { decision: 'approve', role: approvalRole }, t('countryKnowledge.done.approve'))
    if (step === 'reject') return post('decision', { decision: 'reject', role: rejectRole }, t('countryKnowledge.done.reject'))
    if (step === 'rollback') return post('rollback', { reason: t('countryKnowledge.rollbackReason') }, t('countryKnowledge.done.rollback'))
    return post('publish', { channel: step }, t(`countryKnowledge.done.${step}`))
  }

  const noRole = canManage && secondReviewDue && !authored && reviewRole === null ? t('countryKnowledge.noDueRole', { roles: dueRoles.map((role) => t(`countryKnowledge.roles.${role}`)).join(', ') }) : null
  if (!primary && !canReview && !noRole) return null
  return (
    <>
      <div className={cn('flex flex-wrap items-center justify-end gap-3', className)} data-testid="release-bar">
        {/* A warning refuses nothing: the reviewer reads it before approving or publishing. */}
        {(view.warnings ?? []).map((warning) => (
          <p key={warning.code} className="text-warning w-full text-sm" data-testid={`change-request-warning-${warning.code}`}>
            {t(`countryKnowledge.warnings.${warning.code}`)}
          </p>
        ))}
        {primary?.why ? (
          <p className="text-muted-foreground mr-auto text-sm">
            {primary.why}
          </p>
        ) : null}
        {noRole ? <p className="text-muted-foreground mr-auto text-sm">{noRole}</p> : null}
        {canReview ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming('dispute')} data-testid="second-review-dispute">
              {t('countryKnowledge.steps.dispute')}
            </Button>
            <Button variant={primary ? 'secondary' : 'default'} disabled={busy || open > 0 || wrong > 0} onClick={() => setConfirming('confirm')} data-testid="second-review-confirm">
              {t('countryKnowledge.steps.confirm')}
            </Button>
          </>
        ) : null}
        {view.status === 'submitted' && wrong > 0 ? (
          <Button variant="secondary" disabled={busy} onClick={() => setConfirming('reject')}>
            {t('countryKnowledge.steps.reject')}
          </Button>
        ) : null}
        {primary ? (
          <Button
            variant={primary.step === 'rollback' ? 'secondary' : 'default'}
            disabled={busy || !primary.enabled}
            onClick={() => setConfirming(primary.step)}
            className={cn(primary.step === 'rollback' && 'text-destructive')}
            data-testid={`change-request-step-${primary.step}`}
          >
            {t(`countryKnowledge.steps.${primary.step}`)}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(isOpen) => (isOpen ? null : setConfirming(null))}
        title={confirming ? t(`countryKnowledge.confirm.${confirming}.title`) : ''}
        description={confirming ? t(`countryKnowledge.confirm.${confirming}.body`) : ''}
        confirmLabel={confirming ? t(`countryKnowledge.steps.${confirming}`) : ''}
        cancelLabel={t('countryKnowledge.cancel')}
        tone={['rollback', 'stable', 'reject', 'alone', 'dispute'].includes(confirming ?? '') ? 'warning' : 'default'}
        confirmDisabled={confirming === 'alone' && reason.trim().length < MIN_OVERRIDE_REASON}
        onConfirm={() => (confirming ? void run(confirming) : undefined)}
      >
        {confirming === 'alone' ? (
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">{t('countryKnowledge.aloneReason')}</span>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={500} data-testid="approve-alone-reason" />
            <span className="text-muted-foreground text-xs">{t('countryKnowledge.aloneReasonHint')}</span>
          </label>
        ) : null}
      </ConfirmDialog>
    </>
  )
}
