'use client'

import { useRef, type ComponentProps, type JSX } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { LOOK_FILES, takeLookFiles } from '../lib/look-files'

/** „Upload letterhead“: the shortest way to a look, one of the office's own files. */
export function LookFileButton({
  onFiles,
  onRefused,
  ...props
}: {
  onFiles: (files: File[]) => void
  /** Says it in place; a passing notice says it otherwise. */
  onRefused?: (names: string[]) => void
} & Omit<ComponentProps<typeof Button>, 'onClick' | 'children'>): JSX.Element {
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
          void takeLookFiles(files).then(({ taken, refused }) => {
            if (refused.length > 0) (onRefused ?? (() => toast.error(t('invite.notReadable', { files: refused.join(', ') }))))(refused)
            if (taken.length > 0) onFiles(taken)
          })
        }}
      />
    </>
  )
}
