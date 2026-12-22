'use client'

import type { JSX } from 'react'
import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'

import { Button, type ButtonProps } from '@/components/ui/button'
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

interface CreateProjectDialogProps {
  defaultOpen?: boolean
  label?: string
  variant?: ButtonProps['variant']
  size?: ButtonProps['size']
  addressClients?: CreateProjectFormProps['addressClients']
  initial?: CreateProjectFormProps['initial']
}

export function CreateProjectDialog({
  defaultOpen = false,
  label,
  variant = 'default',
  size = 'default',
  addressClients,
  initial,
}: CreateProjectDialogProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const router = useRouter()
  const [open, setOpen] = useState(defaultOpen)

  const handleOpenChange = useCallback(
    (next: boolean): void => {
      setOpen(next)
      if (!next && defaultOpen && new URLSearchParams(window.location.search).get('new') === '1') {
        router.replace(window.location.pathname, { scroll: false })
      }
    },
    [defaultOpen, router],
  )

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant={variant} size={size}>
          <Plus className="size-4" />
          {label ?? t('dialog.newProject')}
        </Button>
      </DialogTrigger>
      <DialogContent
        fullScreenOnMobile
        className="sm:top-[72px] sm:max-h-[calc(100dvh-72px-1.5rem)] sm:max-w-[560px] sm:translate-y-0 sm:rounded-overlay sm:p-7 md:max-w-[920px] md:grid-cols-[minmax(0,1fr)_300px] md:gap-0 md:p-0 lg:grid-cols-[minmax(0,1fr)_360px]"
        onOpenAutoFocus={(event) => {
          if (typeof window.matchMedia !== 'function' || !window.matchMedia('(pointer: coarse)').matches) return
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
      >
        <DialogHeader className="mb-1 gap-1.5 pr-8 md:mb-0 md:px-9 md:pt-9">
          <DialogTitle className="text-2xl">{t('dialog.title')}</DialogTitle>
          <DialogDescription className="text-[15px]">{t('dialog.description')}</DialogDescription>
        </DialogHeader>
        <CreateProjectForm onCancel={() => handleOpenChange(false)} addressClients={addressClients} initial={initial} />
      </DialogContent>
    </Dialog>
  )
}
