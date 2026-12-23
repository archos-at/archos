'use client'

import { useState, type JSX } from 'react'
import { ListChecks } from 'lucide-react'
import { toast } from 'sonner'
import { saveOfficeWorkMode } from '@/adapters/api/work-mode-client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { workModeCopy } from '@/i18n/namespaces/work-mode'

export interface OfficeWorkModeCardProps {
  canEdit: boolean
  initial: boolean
  save?: (on: boolean) => Promise<boolean>
}

export function OfficeWorkModeCard({ canEdit, initial, save = saveOfficeWorkMode }: OfficeWorkModeCardProps): JSX.Element {
  const t = useTranslations(workModeCopy)
  const [on, setOn] = useState(initial)
  const [saving, setSaving] = useState(false)
  const toggle = async (next: boolean): Promise<void> => {
    setOn(next)
    setSaving(true)
    try {
      setOn(await save(next))
      toast.success(t('office.saved'))
    } catch {
      setOn(!next)
      toast.error(t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card data-testid="office-work-mode">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="text-muted-foreground size-4" aria-hidden />
          {t('office.title')}
        </CardTitle>
        <CardDescription>{t('office.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Field orientation="horizontal" className="sm:max-w-xl">
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor="org-work-mode">{t('office.switch')}</FieldLabel>
            <FieldDescription>{t('office.switchHint')}</FieldDescription>
          </div>
          <Switch
            id="org-work-mode"
            checked={on}
            onCheckedChange={(next) => void toggle(next)}
            disabled={!canEdit || saving}
            aria-label={t('office.switch')}
          />
        </Field>
        {!canEdit && <p className="text-muted-foreground text-xs">{t('office.readOnly')}</p>}
      </CardContent>
    </Card>
  )
}
