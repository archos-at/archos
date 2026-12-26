'use client'

import { useState, type FormEvent, type JSX } from 'react'
import { toast } from 'sonner'
import { AddressField, type AddressValue } from '@/components/projects/address-field'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { intakeStartCopy } from '@/i18n/namespaces/intake-start'
import type { IntakeDecision } from '@/lib/project-intake/types'
import { createSiteResolutionClient, type SiteResolutionClient } from '@/lib/site-resolution/client'
import { factDecisions } from '../../../components/project/dialog-facts-section'
import { saveFacts } from '../../../components/project/save-facts'

export function SiteQuestion({
  projectId,
  busy,
  onDecide,
  onRefresh = async () => undefined,
  onLater,
  siteClient: givenSiteClient,
}: {
  projectId: string
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onRefresh?: () => Promise<void>
  onLater: () => void
  siteClient?: SiteResolutionClient
}): JSX.Element {
  const t = useTranslations(intakeStartCopy)
  const [siteClient] = useState(() => givenSiteClient ?? createSiteResolutionClient())
  const [address, setAddress] = useState<AddressValue>({ text: '', place: null, site: null })
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (saving || busy) return
    const before = { address: null, description: null }
    const decisions = factDecisions(before, { address, description: '' })
    if (decisions.length === 0 && !address.site) return
    setSaving(true)
    const outcome = await saveFacts({ projectId, before, address, decisions, siteClient, onDecide, onRefresh })
      .catch(() => 'failed' as const)
      .finally(() => setSaving(false))
    if (outcome === 'failed') toast.error(t('site.failed'))
  }

  return (
    <form
      className="mt-6"
      aria-labelledby="setup-start-site"
      onSubmit={(event) => void submit(event)}
      data-testid="setup-start-site"
    >
      <h2 id="setup-start-site" className="mb-3 text-base font-medium">
        {t('site.title')}
      </h2>
      <AddressField value={address} onChange={setAddress} disabled={saving} siteClient={siteClient} />
      <div className="mt-2 flex gap-2">
        <BusyButton
          type="submit"
          size="sm"
          variant="secondary"
          className="touch-target"
          disabled={address.text.trim() === ''}
          busy={saving}
          blocked={busy}
          busyLabel={t('site.saving')}
          data-attr="setup-start-site-save"
        >
          {t('site.save')}
        </BusyButton>
        <Button type="button" size="sm" variant="ghost" className="text-muted-foreground touch-target" onClick={onLater} data-attr="setup-start-site-later">
          {t('site.later')}
        </Button>
      </div>
    </form>
  )
}
