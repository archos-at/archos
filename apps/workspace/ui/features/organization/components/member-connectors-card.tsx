'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { saveMemberConnectorsAllowed } from '@/adapters/api/member-connectors-client'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'

export interface MemberConnectorsCardProps {
  canEdit: boolean
  initial: boolean
}

export function MemberConnectorsCard({ canEdit, initial }: MemberConnectorsCardProps): JSX.Element {
  const t = useTranslations(organizationCopy, 'memberConnectors')
  const [allowed, setAllowed] = useState(initial)
  const [saving, setSaving] = useState(false)

  const toggle = async (next: boolean): Promise<void> => {
    setAllowed(next)
    setSaving(true)
    try {
      setAllowed(await saveMemberConnectorsAllowed(next))
      toast.success(t('saved'))
    } catch {
      setAllowed(!next)
      toast.error(t('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="member-connectors">
      <Field orientation="horizontal" className="sm:max-w-xl">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="org-member-connectors">{t('label')}</FieldLabel>
          <FieldDescription>{t('hint')}</FieldDescription>
        </div>
        <Switch
          id="org-member-connectors"
          checked={allowed}
          onCheckedChange={(next) => void toggle(next)}
          disabled={!canEdit || saving}
          aria-label={t('label')}
        />
      </Field>
      {!canEdit && <p className="text-muted-foreground text-xs">{t('readOnly')}</p>}
    </div>
  )
}
