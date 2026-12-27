'use client'

import { useState, type JSX } from 'react'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'

/** Whether one model is copied into its project, named with that project where the model lies in several. */
export function CopySwitch({
  model,
  project,
  on,
  onChange,
}: {
  model: string
  project?: string
  on: boolean
  onChange: (on: boolean) => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const [busy, setBusy] = useState(false)
  const change = async (next: boolean): Promise<void> => {
    setBusy(true)
    await onChange(next).finally(() => setBusy(false))
  }
  return (
    <Label className="flex min-h-9 items-center gap-2 text-sm font-normal" {...MODEL_CONTENT}>
      {t('sharing.switch')}
      <Switch
        checked={on}
        disabled={busy}
        onCheckedChange={(next) => void change(next)}
        aria-label={project ? t('sharing.switchNamedTo', { model, project }) : t('sharing.switchNamed', { model })}
        data-attr="cad-model-copying"
      />
    </Label>
  )
}
