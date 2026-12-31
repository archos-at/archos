'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { CreateProjectForm, type CreateProjectFormProps } from './create-project-form'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { useTypedTextGuard } from '@/components/ui/unsaved-edit-confirm'

interface CreateProjectDialogProps {
  defaultOpen?: boolean
  addressClients?: CreateProjectFormProps['addressClients']
  initial?: CreateProjectFormProps['initial']
}

export function CreateProjectDialog({
  defaultOpen = false,
  addressClients,
  initial,
}: CreateProjectDialogProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (defaultOpen) setOpen(true)
  }, [defaultOpen])

  const handleOpenChange = useCallback(
    (next: boolean): void => {
      setOpen(next)
      if (!next && defaultOpen && new URLSearchParams(window.location.search).get('new') === '1') {
        router.replace(window.location.pathname, { scroll: false })
      }
    },
    [defaultOpen, router],
  )

  const guard = useTypedTextGuard(handleOpenChange)

  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogTrigger asChild>
          <Button>
            <Plus className="size-4" />
            {t('dialog.newProject')}
          </Button>
        </DialogTrigger>
        <DialogContent
          fullScreenOnMobile
          onInputCapture={guard.onInputCapture}
          className="sm:top-[84px] sm:max-h-[calc(100dvh-84px-1.5rem)] sm:max-w-[560px] sm:translate-y-0 sm:rounded-overlay sm:p-(--window-pad) sm:[--window-pad:1.75rem]"
          onOpenAutoFocus={(event) => {
            if (typeof window.matchMedia !== 'function' || !window.matchMedia('(pointer: coarse)').matches) return
            event.preventDefault()
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
          }}
        >
          <DialogHeader className="mb-1 gap-1.5 pr-8">
            <DialogTitle className="text-xl">{t('dialog.title')}</DialogTitle>
            <DialogDescription className="text-sm">{t('dialog.description')}</DialogDescription>
          </DialogHeader>
          <CreateProjectForm onCancel={() => handleOpenChange(false)} addressClients={addressClients} initial={initial} />
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
