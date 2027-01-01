'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { SkillApiError, createPlatformSkill } from '@/adapters/api/skills-client'
import { starterBody } from './skill-folder'

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function PlatformSkillCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): JSX.Element {
  const t = useTranslations(platformCopy)
  const router = useRouter()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const guard = useUnsavedEditGuard({ dirty: !pending && (name.trim() !== '' || description.trim() !== ''), onOpenChange })
  const nameValid = NAME.test(name)

  const submit = async () => {
    setPending(true)
    setError(null)
    try {
      const skill = await createPlatformSkill({ name, description: description.trim(), body: starterBody(name) })
      onOpenChange(false)
      router.push(`/app/platform/skills/${encodeURIComponent(skill.id)}`)
    } catch (caught) {
      setError(caught instanceof SkillApiError && caught.serverMessage ? caught.serverMessage : t('skills.saveError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent data-testid="platform-skill-create">
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (nameValid && description.trim()) void submit()
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('skills.createTitle')}</DialogTitle>
              <DialogDescription>{t('skills.create.description')}</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="platform-skill-name">{t('skills.create.name')}</FieldLabel>
              <Input
                id="platform-skill-name"
                value={name}
                autoFocus
                spellCheck={false}
                className="font-mono"
                onChange={(event) => setName(event.target.value)}
                aria-invalid={(name !== '' && !nameValid) || undefined}
              />
              <FieldDescription>{t('skills.create.nameHint')}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="platform-skill-description">{t('skills.create.descriptionLabel')}</FieldLabel>
              <Textarea
                id="platform-skill-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
              <FieldDescription>{t('skills.create.descriptionHint')}</FieldDescription>
            </Field>
            <Arrival>
              {error ? <FieldError>{error}</FieldError> : null}
            </Arrival>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} data-testid="platform-skill-create-cancel">
                {t('skills.cancel')}
              </Button>
              <Button type="submit" data-testid="platform-skill-create-submit" disabled={!nameValid || !description.trim() || pending} loading={pending}>
                {t('skills.create.submit')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
