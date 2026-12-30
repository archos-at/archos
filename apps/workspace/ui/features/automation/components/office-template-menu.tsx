'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { WhileOpen } from '@/components/ui/while-open'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { deleteTaskTemplate, editTaskTemplate } from '@/adapters/api/jobs-client'
import { TEMPLATE_CATEGORIES, type TaskTemplateView, type TemplateCategory } from '@/lib/task-templates/wire'
import { useTypedTextGuard } from '@/components/ui/unsaved-edit-confirm'

interface OfficeTemplateMenuProps {
  projectId: string
  template: TaskTemplateView
  onChanged: (template: TaskTemplateView) => void
  onDeleted: (templateId: string) => void
}

export function OfficeTemplateMenu({ projectId, template, onChanged, onDeleted }: OfficeTemplateMenuProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const remove = async (): Promise<void> => {
    setDeleting(true)
    try {
      await deleteTaskTemplate(projectId, template.id)
      toast.success(t('recommended.manage.deleted'))
      setConfirmDelete(false)
      onDeleted(template.id)
    } catch {
      toast.error(t('recommended.manage.deleteError'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 shrink-0"
            aria-label={t('recommended.manage.more')}
            data-testid="template-manage"
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)} data-testid="template-edit">
            <Pencil className="size-4" aria-hidden />
            {t('recommended.manage.edit')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)} data-testid="template-delete">
            <Trash2 className="size-4" aria-hidden />
            {t('recommended.manage.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <WhileOpen value={editing}>
        {(_, open) => (
          <EditTemplateDialog
            open={open}
            projectId={projectId}
            template={template}
            onClose={() => setEditing(false)}
            onSaved={(saved) => {
              setEditing(false)
              onChanged(saved)
            }}
          />
        )}
      </WhileOpen>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        tone="destructive"
        title={t('recommended.manage.deleteTitle')}
        description={t('recommended.manage.deleteDescription', { name: template.name })}
        confirmLabel={t('recommended.manage.deleteConfirm')}
        cancelLabel={t('recommended.manage.cancel')}
        pending={deleting}
        onConfirm={remove}
      />
    </>
  )
}

function EditTemplateDialog({
  open,
  projectId,
  template,
  onClose,
  onSaved,
}: {
  projectId: string
  template: TaskTemplateView
  onClose: () => void
  open: boolean
  onSaved: (template: TaskTemplateView) => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [name, setName] = useState(template.name)
  const [description, setDescription] = useState(template.description ?? '')
  const [category, setCategory] = useState<TemplateCategory>(template.category)
  const [prompt, setPrompt] = useState(template.prompt)
  const [saving, setSaving] = useState(false)

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const saved = await editTaskTemplate(projectId, template.id, {
        name: name.trim(),
        description: description.trim() || null,
        category,
        prompt: prompt.trim(),
      })
      toast.success(t('recommended.manage.saved'))
      onSaved(saved)
    } catch {
      toast.error(t('recommended.manage.saveError'))
    } finally {
      setSaving(false)
    }
  }

  const guard = useTypedTextGuard((next) => !next && onClose())

  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent className="sm:max-w-lg" onInputCapture={guard.onInputCapture} data-testid="template-edit-dialog">
          <DialogHeader className="text-left">
            <DialogTitle>{t('recommended.manage.editTitle')}</DialogTitle>
            <DialogDescription>{t('recommended.manage.editDescription')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="template-edit-name">{t('recommended.manage.name')}</FieldLabel>
                <Input
                  id="template-edit-name"
                  value={name}
                  maxLength={200}
                  required
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="template-edit-description">{t('recommended.manage.description')}</FieldLabel>
                <Textarea
                  id="template-edit-description"
                  rows={3}
                  maxLength={400}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="template-edit-prompt">{t('recommended.manage.prompt')}</FieldLabel>
                <Textarea
                  id="template-edit-prompt"
                  rows={6}
                  maxLength={8000}
                  required
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel>{t('recommended.manage.category')}</FieldLabel>
                <Select value={category} onValueChange={(value) => setCategory(value as TemplateCategory)}>
                  <SelectTrigger className="w-full" aria-label={t('recommended.manage.category')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TEMPLATE_CATEGORIES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(`recommended.category.${value}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-6">
              <Button type="button" variant="secondary" onClick={onClose} data-testid="template-edit-cancel">
                {t('recommended.manage.cancel')}
              </Button>
              <BusyButton
                type="submit"
                busy={saving}
                busyLabel={t('recommended.manage.saving')}
                disabled={name.trim() === '' || prompt.trim() === ''}
                data-testid="template-edit-save"
              >
                {t('recommended.manage.save')}
              </BusyButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
