'use client'

import type { JSX } from 'react'
import { useState } from 'react'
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
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { checkNewPath } from './skill-folder'

export type PathDialogState =
  | { mode: 'add'; initial: string }
  | { mode: 'rename'; initial: string }

interface SkillPathDialogProps {
  state: PathDialogState | null
  taken: readonly string[]
  onClose: () => void
  onSubmit: (path: string, upload: Uint8Array | null) => void
}

export function SkillPathDialog({ state, taken, onClose, onSubmit }: SkillPathDialogProps): JSX.Element {
  return (
    <WhileOpen value={state}>
      {(state, open) => (
        <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
          <PathForm key={`${state.mode}:${state.initial}`} state={state} taken={taken} onSubmit={onSubmit} onClose={onClose} />
        </Dialog>
      )}
    </WhileOpen>
  )
}

function PathForm({
  state,
  taken,
  onSubmit,
  onClose,
}: Omit<SkillPathDialogProps, 'state'> & { state: PathDialogState }): JSX.Element {
  const t = useTranslations(platformCopy)
  const [path, setPath] = useState(state.initial)
  const [upload, setUpload] = useState<Uint8Array | null>(null)
  const [touched, setTouched] = useState(false)
  const others = taken.filter((other) => state.mode === 'add' || other !== state.initial)
  const problem = checkNewPath(path, others)
  const unchanged = state.mode === 'rename' && path === state.initial

  return (
    <DialogContent data-testid="skill-path-dialog">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          setTouched(true)
          if (problem || unchanged) return
          onSubmit(path, upload)
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(state.mode === 'add' ? 'skills.page.addTitle' : 'skills.page.renameTitle')}</DialogTitle>
          <DialogDescription>{t('skills.page.pathHint')}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="skill-file-path">{t('skills.page.pathLabel')}</FieldLabel>
          <Input
            id="skill-file-path"
            value={path}
            autoFocus
            spellCheck={false}
            className="font-mono"
            onChange={(event) => setPath(event.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={(touched && problem !== null) || undefined}
          />
          <Arrival>
            {touched && problem ? <FieldError>{t(`skills.page.pathErrors.${problem}`)}</FieldError> : null}
          </Arrival>
        </Field>
        {state.mode === 'add' ? (
          <Field>
            <FieldLabel htmlFor="skill-file-upload">{t('skills.page.uploadLabel')}</FieldLabel>
            <Input
              id="skill-file-upload"
              type="file"
              onChange={(event) => {
                const chosen = event.target.files?.[0]
                if (!chosen) return setUpload(null)
                void chosen.arrayBuffer().then((buffer) => {
                  setUpload(new Uint8Array(buffer))
                  if (path.endsWith('/') || !path) setPath(`${path}${chosen.name}`)
                })
              }}
            />
            <FieldDescription>{t('skills.page.uploadHint')}</FieldDescription>
          </Field>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} data-testid="platform-skill-path-cancel">
            {t('skills.cancel')}
          </Button>
          <Button type="submit" disabled={unchanged} data-testid="platform-skill-path-submit">
            {t(state.mode === 'add' ? 'skills.page.addConfirm' : 'skills.page.renameConfirm')}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
