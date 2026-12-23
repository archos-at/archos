'use client'

import { useState, type FormEvent, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { problemOf, type SignInProblem } from '../lib/sign-in-problem'

export interface SignInKeyDialogProps {
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (key: string) => Promise<void>
}

export function SignInKeyDialog({ name, open, onOpenChange, onSubmit }: SignInKeyDialogProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<SignInProblem | null>(null)

  const change = (next: boolean): void => {
    if (busy) return
    setKey('')
    setProblem(null)
    onOpenChange(next)
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await onSubmit(key.trim())
      setKey('')
      onOpenChange(false)
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent aria-busy={busy || undefined}>
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('key.title', { name })}</DialogTitle>
            <DialogDescription>{t('key.description')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="connector-key">{t('key.label')}</FieldLabel>
            <Input
              id="connector-key"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              aria-invalid={problem !== null || undefined}
              aria-describedby={problem ? 'connector-key-error' : undefined}
            />
            {problem && <FieldError id="connector-key-error">{t(`problem.${problem}`, { name })}</FieldError>}
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={busy} data-testid="connector-key-cancel">
                {t('key.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" loading={busy} disabled={key.trim() === ''} data-testid="connector-key-submit">
              {t('key.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
