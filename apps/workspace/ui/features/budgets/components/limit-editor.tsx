'use client'

import { type FC, type ReactNode, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ApiRequestError } from '@/adapters/api/api-error'
import { removeBudgetPolicy, setBudgetPolicy } from '@/adapters/api/budgets-client'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { formatDecimalInput, parseDecimalInput } from '@/lib/text/parse-decimal'
import { budgetLimitSchema } from '@/lib/budgets/platform-contract'

export interface PolicyDto {
  id: string
  scope: 'organization' | 'member' | 'project'
  subjectId: string | null
  dailyLimit: string | null
  monthlyLimit: string | null
}

export type LimitInput = { ok: true; value: number | null } | { ok: false }

export const readLimit = (value: string, locale: string): LimitInput => {
  const parsed = parseDecimalInput(value, locale)
  if (parsed.status === 'blank') return { ok: true, value: null }
  if (parsed.status === 'invalid' || !budgetLimitSchema.safeParse(parsed.value).success) return { ok: false }
  return { ok: true, value: parsed.value }
}

const limitText = (stored: string | null | undefined, locale: string): string =>
  stored == null ? '' : formatDecimalInput(Number.parseFloat(stored), locale)

export const LimitEditor: FC<{
  scope: 'member' | 'project'
  subjectId: string
  current: Pick<PolicyDto, 'dailyLimit' | 'monthlyLimit'> | undefined
  unitWord: string
  subjectLabel?: string
  onSaved: () => Promise<void>
  trigger: ReactNode
}> = ({ scope, subjectId, current, unitWord, subjectLabel, onSaved, trigger }) => {
  const t = useTranslations(organizationCopy)
  const tCommon = useTranslations(commonCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const [daily, setDaily] = useState('')
  const [monthly, setMonthly] = useState('')
  const [busy, setBusy] = useState(false)

  const openEditor = (next: boolean) => {
    if (next && !open) {
      setDaily(limitText(current?.dailyLimit, locale))
      setMonthly(limitText(current?.monthlyLimit, locale))
    }
    setOpen(next)
  }

  const dailyInput = readLimit(daily, locale)
  const monthlyInput = readLimit(monthly, locale)
  const limitsValid = dailyInput.ok && monthlyInput.ok

  const save = async (): Promise<void> => {
    if (!dailyInput.ok || !monthlyInput.ok) return
    setBusy(true)
    try {
      await setBudgetPolicy({
        scope,
        subjectId,
        dailyLimit: dailyInput.value,
        monthlyLimit: monthlyInput.value,
      })
      toast.success(t('budgets.policySaved'))
      setOpen(false)
      await onSaved()
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 422) {
        toast.error(t('budgets.limitsRejected'))
        return
      }
      toast.error(t('budgets.policySaveError'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    setBusy(true)
    try {
      await removeBudgetPolicy({ scope, subjectId })
      toast.success(t('budgets.policyRemoved'))
      setOpen(false)
      await onSaved()
    } catch {
      toast.error(t('budgets.policyRemoveError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={openEditor}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="sm:max-w-sm"
        closeLabel={tCommon('actions.close')}
        {...(subjectLabel ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader>
          <DialogTitle>{t('budgets.setLimit')}</DialogTitle>
          {subjectLabel && <DialogDescription>{subjectLabel}</DialogDescription>}
        </DialogHeader>
        <form
          className="contents"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) void save()
          }}
        >
          <div className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor={`limit-daily-${subjectId}`}>
                {t('budgets.dailyLimit', { unit: unitWord })}
              </FieldLabel>
              <Input
                id={`limit-daily-${subjectId}`}
                inputMode="decimal"
                value={daily}
                onChange={(e) => setDaily(e.target.value)}
                placeholder={t('budgets.noLimitPlaceholder')}
                aria-invalid={!dailyInput.ok || undefined}
              />
              <Arrival>
                {!dailyInput.ok && <FieldError>{t('budgets.limitInvalid')}</FieldError>}
              </Arrival>
            </Field>
            <Field>
              <FieldLabel htmlFor={`limit-monthly-${subjectId}`}>
                {t('budgets.monthlyLimit', { unit: unitWord })}
              </FieldLabel>
              <Input
                id={`limit-monthly-${subjectId}`}
                inputMode="decimal"
                value={monthly}
                onChange={(e) => setMonthly(e.target.value)}
                placeholder={t('budgets.noLimitPlaceholder')}
                aria-invalid={!monthlyInput.ok || undefined}
              />
              <Arrival>
                {!monthlyInput.ok && <FieldError>{t('budgets.limitInvalid')}</FieldError>}
              </Arrival>
            </Field>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || !limitsValid}>
              {tCommon('actions.save')}
            </Button>
            {current && (
              <Button type="button" variant="ghost" onClick={() => void remove()} disabled={busy}>
                <Trash2 className="mr-1 size-3.5" aria-hidden />
                {t('budgets.removePolicy')}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
