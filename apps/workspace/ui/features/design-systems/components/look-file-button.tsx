'use client'

import { useRef, type ComponentProps, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { LOOK_FILES } from '../lib/look-files'

/** „Upload letterhead“: the shortest way to a look, one of the office's own files. */
export function LookFileButton({
  onFiles,
  ...props
}: { onFiles: (files: File[]) => void } & Omit<ComponentProps<typeof Button>, 'onClick' | 'children'>): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button data-attr="appearance-letterhead-upload" {...props} onClick={() => input.current?.click()}>
        {t('invite.upload')}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        accept={LOOK_FILES}
        aria-label={t('invite.upload')}
        data-testid="look-file-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
    </>
  )
}
