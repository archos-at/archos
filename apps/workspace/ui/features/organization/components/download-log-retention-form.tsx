'use client'

import { type FC, useState } from 'react'
import { toast } from 'sonner'

import { saveDownloadLogRetention } from '@/adapters/api/download-log-client'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import {
  DOWNLOAD_LOG_MAX_RETENTION_DAYS,
  DOWNLOAD_LOG_MIN_RETENTION_DAYS,
  isValidRetentionDays,
} from '@/lib/download-log/kinds'

interface DownloadLogRetentionFormProps {
  initialDays: number
}

export const DownloadLogRetentionForm: FC<DownloadLogRetentionFormProps> = ({ initialDays }) => {
  const t = useTranslations(organizationCopy)
  const [text, setText] = useState(String(initialDays))
  const [saved, setSaved] = useState(initialDays)
  const [saving, setSaving] = useState(false)

  const days = Number(text)
  const valid = text.trim() !== '' && isValidRetentionDays(days)
  const dirty = valid && days !== saved

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const result = await saveDownloadLogRetention(days)
      setSaved(result.days)
      toast.success(t('downloadLog.retentionCard.saved'))
    } catch {
      toast.error(t('downloadLog.retentionCard.error'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-3 sm:max-w-md"
      onSubmit={(event) => {
        event.preventDefault()
        if (dirty) void save()
      }}
    >
      <Field>
        <FieldLabel htmlFor="download-log-retention">{t('downloadLog.retentionCard.label')}</FieldLabel>
        <Input
          id="download-log-retention"
          type="number"
          inputMode="numeric"
          min={DOWNLOAD_LOG_MIN_RETENTION_DAYS}
          max={DOWNLOAD_LOG_MAX_RETENTION_DAYS}
          step={1}
          value={text}
          aria-invalid={!valid}
          onChange={(event) => setText(event.target.value)}
        />
        <FieldDescription>{t('downloadLog.retentionCard.hint')}</FieldDescription>
        <Arrival>
          {!valid && <FieldError>{t('downloadLog.retentionCard.invalid')}</FieldError>}
        </Arrival>
      </Field>
      <div>
        <Button type="submit" disabled={saving || !dirty} data-attr="office-download-log-retention-save">
          {saving ? t('downloadLog.retentionCard.saving') : t('downloadLog.retentionCard.save')}
        </Button>
      </div>
    </form>
  )
}
