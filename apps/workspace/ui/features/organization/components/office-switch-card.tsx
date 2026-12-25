'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { saveConfidentialReleaseForbidden } from '@/adapters/api/confidential-release-client'
import { saveMemberConnectorsAllowed } from '@/adapters/api/member-connectors-client'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'

const SWITCHES = {
  confidentialRelease: { testId: 'confidential-release', save: saveConfidentialReleaseForbidden },
  memberConnectors: { testId: 'member-connectors', save: saveMemberConnectorsAllowed },
} as const

export interface OfficeSwitchCardProps {
  kind: keyof typeof SWITCHES
  canEdit: boolean
  initial: boolean
}

export function OfficeSwitchCard({ kind, canEdit, initial }: OfficeSwitchCardProps): JSX.Element {
  const t = useTranslations(organizationCopy, kind)
  const { testId, save } = SWITCHES[kind]
  const [on, setOn] = useState(initial)
  const [saving, setSaving] = useState(false)

  const toggle = async (next: boolean): Promise<void> => {
    setOn(next)
    setSaving(true)
    try {
      setOn(await save(next))
      toast.success(t('saved'))
    } catch {
      setOn(!next)
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid={testId}>
      <Field orientation="horizontal" className="sm:max-w-xl">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor={`org-${testId}`}>{t('label')}</FieldLabel>
          <FieldDescription>{t('hint')}</FieldDescription>
        </div>
        <Switch
          id={`org-${testId}`}
          checked={on}
          onCheckedChange={(next) => void toggle(next)}
          disabled={!canEdit || saving}
          aria-label={t('label')}
        />
      </Field>
      {!canEdit && <p className="text-muted-foreground text-xs">{t('readOnly')}</p>}
    </div>
  )
}
