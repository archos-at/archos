'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useTranslations } from '@/i18n'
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
import {
  composeDocumentName,
  documentDisplayName,
  nameWithoutMarkdownEnding,
  splitDocumentName,
  validateDocumentName,
  type DocumentNameError,
} from '@/lib/documents/display-name'
import { isPageFile } from '../../document-kind'
import type { ActionableDocument, RenameOutcome } from './use-document-actions'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { DOCUMENT_SCOPE_COPY, type DocumentScope } from './document-scope'

export interface RenameDocumentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  document: ActionableDocument
  scope: DocumentScope
  onRename: (displayName: string | null) => Promise<RenameOutcome>
  pending?: boolean
  onCloseAutoFocus?: (event: Event) => void
}

export function RenameDocumentDialog({
  open,
  onOpenChange,
  document,
  scope,
  onRename,
  pending = false,
  onCloseAutoFocus,
}: RenameDocumentDialogProps) {
  const t = useTranslations(DOCUMENT_SCOPE_COPY[scope])
  const tPages = useTranslations(pagesCopy)
  const currentName = documentDisplayName(document)
  const ownName = documentDisplayName({ ...document, displayName: null })
  const written = document.displayName?.trim() || document.filename
  const { extension } = splitDocumentName(written)
  const stem = extension !== '' && currentName.endsWith(extension) ? currentName.slice(0, -extension.length) : currentName
  const [value, setValue] = useState(stem)
  const [error, setError] = useState<DocumentNameError | 'nameTaken' | null>(null)
  const [takenName, setTakenName] = useState('')

  useEffect(() => {
    if (!open) return
    setValue(stem)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, document.id])

  const nextName = composeDocumentName(value, written)
  const unchanged = value.trim() === stem || nextName === currentName
  const isPage = isPageFile(document)
  const isRenamed = !isPage && currentName !== ownName

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    const validated = validateDocumentName(nextName, { isTitle: isPage })
    if (!validated.ok) {
      setError(validated.reason)
      return
    }
    if (unchanged) {
      onOpenChange(false)
      return
    }
    settle(await onRename(validated.value), validated.value)
  }

  const handleRestore = async () => {
    if (pending) return
    settle(await onRename(null), ownName)
  }

  const settle = (outcome: RenameOutcome, asked: string) => {
    if (outcome === 'renamed') onOpenChange(false)
    if (outcome !== 'nameTaken') return
    setTakenName(isPage ? nameWithoutMarkdownEnding(asked) : asked)
    setError('nameTaken')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-[440px]" onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle className="text-base leading-snug">{isPage ? tPages('rename.title') : t('rename.title')}</DialogTitle>
            <DialogDescription>{isPage ? tPages('rename.description') : t('rename.description')}</DialogDescription>
          </DialogHeader>

          <Field className="mt-4">
            <FieldLabel htmlFor="document-rename-input">{isPage ? tPages('rename.label') : t('rename.label')}</FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id="document-rename-input"
                value={value}
                onChange={(event) => {
                  setValue(event.target.value)
                  setError(null)
                }}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                enterKeyHint="done"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={pending}
                aria-invalid={error !== null}
                aria-describedby={error ? 'document-rename-error' : isPage ? undefined : 'document-rename-hint'}
                className="flex-1"
              />
              {extension !== '' && !isPage && (
                <span
                  className="shrink-0 rounded-inline bg-muted px-2 py-1 font-mono text-xs text-muted-foreground"
                  data-testid="rename-extension"
                >
                  {extension}
                </span>
              )}
            </div>
            {error ? (
              <FieldError id="document-rename-error" data-testid="rename-error">
                {isPage ? tPages(`rename.${error}`, { name: takenName }) : t(`rename.errors.${error}`, { name: takenName })}
              </FieldError>
            ) : (
              !isPage && <FieldDescription id="document-rename-hint">{t('rename.hint')}</FieldDescription>
            )}
          </Field>

          <DialogFooter className="mt-5 sm:flex-wrap">
            {/* Recovery sits with the other controls rather than in a menu one
                level up: the person who wants the original name back is already
                looking at the field that took it away. */}
            {isRenamed && (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                onClick={() => void handleRestore()}
                disabled={pending}
              >
                {t('rename.restore')}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              {t('rename.cancel')}
            </Button>
            <Button type="submit" disabled={pending || value.trim() === ''} data-testid="rename-submit">
              {pending ? t('rename.saving') : t('rename.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
