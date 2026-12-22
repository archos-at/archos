'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { saveModelSharing } from '@/adapters/api/model-states-client'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'

export interface ModelSharingCardProps {
  canEdit: boolean
  initial: boolean
}

export function ModelSharingCard({ canEdit, initial }: ModelSharingCardProps): JSX.Element {
  const t = useTranslations(organizationCopy)
  const [on, setOn] = useState(initial)
  const [saving, setSaving] = useState(false)

  const toggle = async (next: boolean): Promise<void> => {
    setOn(next)
    setSaving(true)
    try {
      setOn(await saveModelSharing(next))
      toast.success(t('modelSharing.saved'))
    } catch {
      setOn(!next)
      toast.error(t('modelSharing.saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="model-sharing">
      <Field orientation="horizontal" className="sm:max-w-xl">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="org-model-sharing">{t('modelSharing.label')}</FieldLabel>
          <FieldDescription>{t('modelSharing.hint')}</FieldDescription>
        </div>
        <Switch
          id="org-model-sharing"
          checked={on}
          onCheckedChange={(next) => void toggle(next)}
          disabled={!canEdit || saving}
          aria-label={t('modelSharing.label')}
        />
      </Field>
      {!canEdit && <p className="text-muted-foreground text-xs">{t('modelSharing.readOnly')}</p>}
    </div>
  )
}
