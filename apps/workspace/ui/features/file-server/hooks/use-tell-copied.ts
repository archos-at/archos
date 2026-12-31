'use client'

import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { KeptFile } from '@/lib/file-server/wire'
import { toldOf, whereaboutsOf } from '../lib/keeping'

export interface ToldCopied {
  /** How many were copied, updated, there already or not copied. */
  say: (files: readonly KeptFile[]) => string
  /** Where the new copies are. Nothing without new ones. */
  describe: (files: readonly KeptFile[], folder?: string) => string | undefined
}

export function useTellCopied(): ToldCopied {
  const t = useTranslations(fileServerCopy)
  return {
    say: (files) => toldOf(files, (sentence, { endings, ...about }) => t(sentence, { ...about, endings: endings.join(', ') })),
    describe: (files, folder) => {
      const where = whereaboutsOf(files, folder)
      if (!where) return undefined
      const alike = files.flatMap(({ sameAs }) => (sameAs ? [sameAs.name] : []))
      return [t(`place.went.${where.at}`, where.at === 'several' ? { count: where.count } : { folder: 'folder' in where ? where.folder : '' }), t('place.serverUnchanged'), alike.length > 0 && t('place.sameAs', { count: alike.length, name: alike[0] })].filter(Boolean).join(' ')
    },
  }
}
