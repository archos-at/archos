'use client'

import { type FC, useCallback, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { SaveButton } from '@/components/form/save-button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { ORG_INSTRUCTIONS_MAX_CHARS } from '@/lib/org-instructions/constants'
import { cn } from '@/lib/utils'
import { useLeaveGuard } from '@/components/ui/use-leave-guard'

interface OrgInstructionsFormProps {
  initialInstructions: string | null
}

export const OrgInstructionsForm: FC<OrgInstructionsFormProps> = ({ initialInstructions }) => {
  const t = useTranslations(organizationCopy)
  const tCommon = useTranslations(commonCopy)

  const [text, setText] = useState(initialInstructions ?? '')
  const [baseline, setBaseline] = useState(initialInstructions ?? '')
  const [saving, setSaving] = useState(false)
  const [savedHere, setSavedHere] = useState(false)
  const [confirmingClear, setConfirmingClear] = useState(false)

  const remaining = ORG_INSTRUCTIONS_MAX_CHARS - text.length
  const overCap = remaining < 0
  const isDirty = text.trim() !== baseline.trim()
  const leaving = useLeaveGuard(isDirty)

  const submit = useCallback(
    async (next: string) => {
      setSaving(true)
      try {
        const res = await fetch('/api/organization/instructions', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ instructions: next }),
        })
        if (!res.ok) throw new Error(`Save failed (${res.status})`)
        setBaseline(next.trim())
        setText(next)
        setSavedHere(next.trim() !== '')
      } catch {
        toast.error(t('instructions.saveError'))
      } finally {
        setSaving(false)
      }
    },
    [t],
  )

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="org-instructions">{t('instructions.label')}</FieldLabel>
        <Textarea
          id="org-instructions"
          value={text}
          rows={8}
          className="max-h-72 overflow-y-auto"
          aria-invalid={overCap || undefined}
          aria-describedby="org-instructions-counter"
          placeholder={t('instructions.placeholder')}
          onChange={(event) => setText(event.target.value)}
          onCommit={saving || overCap || !isDirty ? undefined : () => void submit(text)}
        />
        <FieldDescription>{t('instructions.hint')}</FieldDescription>
        <p
          id="org-instructions-counter"
          aria-live="polite"
          className={cn('text-xs', overCap ? 'text-destructive' : 'text-muted-foreground')}
          data-testid="org-instructions-counter"
        >
          {overCap
            ? t('instructions.overCap', { over: -remaining })
            : t('instructions.remaining', {
                used: text.length,
                max: ORG_INSTRUCTIONS_MAX_CHARS,
              })}
        </p>
      </Field>

      {/* Save is the thumb's button: full width on a phone. Clearing sits apart
          from it, below on a phone and at the far end on a desktop, and asks
          first: it is a one-tap write of an empty instruction, and next to Save
          a one-handed tap lands on it as easily as on its neighbour. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <SaveButton
          className="max-sm:w-full"
          onClick={() => void submit(text)}
          busy={saving}
          saved={savedHere && !isDirty}
          disabled={overCap || !isDirty}
          busyLabel={t('instructions.saving')}
          savedLabel={tCommon('states.saved')}
        >
          {t('instructions.save')}
        </SaveButton>
        {/* Clearing is its own act, not "save an empty box": the box is often
            emptied on the way to rewriting it, and a Save that was disabled
            because nothing had changed yet must not become the thing that
            wipes the instruction. */}
        <Button
          variant="ghost"
          className="text-destructive hover:bg-danger-subtle hover:text-destructive max-sm:w-full sm:ml-auto"
          onClick={() => setConfirmingClear(true)}
          disabled={saving || (text === '' && baseline === '')}
        >
          {t('instructions.clear')}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmingClear}
        onOpenChange={setConfirmingClear}
        title={t('instructions.clearConfirmTitle')}
        description={t('instructions.clearConfirmBody')}
        confirmLabel={t('instructions.clear')}
        cancelLabel={tCommon('actions.cancel')}
        onConfirm={async () => {
          await submit('')
          setConfirmingClear(false)
        }}
      />
      {leaving}
    </FieldGroup>
  )
}
