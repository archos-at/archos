'use client'

import { type JSX, useCallback, useEffect, useState } from 'react'
import { Handshake, Lock, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { SectionLabel } from '@/components/ui/section-label'
import { Switch } from '@/components/ui/switch'
import { SectionCard } from '@/features/platform/components/section-card'
import { usePlatformCan } from '@/features/platform/platform-access'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { platformCopy } from '@/i18n/namespaces/platform'
import type { HandoverAct, HandoversView, HandoverView } from '@/lib/agent-api/handover-wire'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'

const HANDOVERS_PATH = '/api/platform/handovers'
const ALWAYS_ASKED = ['approve', 'undo', 'reach', 'handover'] as const

export function HandoverCard(): JSX.Element {
  const t = useTranslations(platformCopy, 'agents.handover')
  const tc = useTranslations(commonCopy)
  const { locale } = useLocale()
  const canManage = usePlatformCan(PLATFORM_PERMISSIONS.settingsManage)
  const [handovers, setHandovers] = useState<HandoverView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState<HandoverAct | null>(null)
  const [saving, setSaving] = useState<HandoverAct | null>(null)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const res = await fetch(HANDOVERS_PATH)
      if (!res.ok) throw new Error(String(res.status))
      setHandovers(((await res.json()) as HandoversView).handovers)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const save = useCallback(
    async (act: HandoverAct, handedOver: boolean) => {
      setSaving(act)
      try {
        const res = await fetch(`${HANDOVERS_PATH}/${act}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ handedOver }),
        })
        if (!res.ok) throw new Error(String(res.status))
        setHandovers(((await res.json()) as HandoversView).handovers)
        toast.success(t(handedOver ? 'given' : 'taken'))
      } catch {
        toast.error(t('saveError'))
        setHandovers(null)
        await load()
      } finally {
        setSaving(null)
        setAsking(null)
      }
    },
    [load, t],
  )

  return (
    <SectionCard
      title={t('title')}
      description={t('description')}
      loading={handovers === null && !failed}
      skeletonRows={2}
      error={failed}
      errorMessage={t('loadError')}
      onRetry={() => void load()}
      testId="platform-handover"
    >
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={t('confirmTitle')}
        description={asking ? t(`acts.${asking}.confirm`) : undefined}
        confirmLabel={t('confirmCta')}
        cancelLabel={tc('actions.cancel')}
        tone="warning"
        icon={Handshake}
        onConfirm={async () => {
          if (asking) await save(asking, true)
        }}
      />

      <Arrival>
        {canManage ? null : (
          <Alert className="mb-2">
            <Lock aria-hidden />
            <AlertDescription>{t('readOnly')}</AlertDescription>
          </Alert>
        )}
      </Arrival>

      <ul className="flex flex-col divide-y">
        {(handovers ?? []).map(({ act, handedOver, since }) => (
          <li key={act} className="flex items-start justify-between gap-6 py-4 first:pt-0">
            <div className="min-w-0">
              <label htmlFor={`handover-${act}`} className="text-sm font-medium">
                {t(`acts.${act}.title`)}
              </label>
              <p id={`handover-${act}-hint`} className="text-muted-foreground mt-0.5 text-sm">
                {t(`acts.${act}.hint`)}
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                {handedOver && since
                  ? t('since', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(since)) })
                  : t('asks')}
              </p>
            </div>
            <Switch
              id={`handover-${act}`}
              aria-describedby={`handover-${act}-hint`}
              checked={handedOver}
              disabled={!canManage || saving !== null}
              onCheckedChange={(on) => (on ? setAsking(act) : void save(act, false))}
            />
          </li>
        ))}
      </ul>

      <section className="flex flex-col gap-2 border-t pt-4">
        <SectionLabel as="h3">{t('always.title')}</SectionLabel>
        <ul className="flex flex-col gap-1.5 text-sm">
          {ALWAYS_ASKED.map((key) => (
            <li key={key} className="flex items-start gap-2">
              <ShieldCheck className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{t(`always.${key}`)}</span>
            </li>
          ))}
        </ul>
      </section>
    </SectionCard>
  )
}
