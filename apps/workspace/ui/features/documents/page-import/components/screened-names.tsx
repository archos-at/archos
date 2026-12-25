import type { JSX } from 'react'
import { ShieldAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { describeNameMatch } from '@/lib/upload-screening/quarantine'
import type { ScreenedName } from '../lib/page-import-plan'

export function ScreenedNames({
  screened,
  released,
  onRelease,
}: {
  screened: readonly ScreenedName[]
  released: ReadonlySet<string>
  onRelease: (keys: readonly string[], released: boolean) => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tFiles = useTranslations(filesCopy)
  const keys = screened.map(({ key }) => key)
  const count = keys.filter((key) => released.has(key)).length
  return (
    <Alert variant="warning" data-testid="page-import-screened">
      <ShieldAlert aria-hidden />
      <AlertTitle>{t('import.screened.title', { count: screened.length })}</AlertTitle>
      <AlertDescription className="space-y-2">
        <span className="block">{t('import.screened.body')}</span>
        <ul className="space-y-1.5 text-xs">
          {screened.length > 1 && (
            <li>
              <label className="flex items-center gap-2 font-medium pointer-coarse:min-h-11">
                <Checkbox
                  checked={count === 0 ? false : count === keys.length || 'indeterminate'}
                  onCheckedChange={(checked) => onRelease(keys, checked === true)}
                  data-attr="page-import-release-all"
                  data-testid="page-import-release-all"
                />
                {t('import.screened.all')}
              </label>
            </li>
          )}
          {screened.map(({ key, path, matches }) => (
            <li key={key}>
              <label className="flex items-start gap-2 pointer-coarse:min-h-11">
                <Checkbox
                  checked={released.has(key)}
                  onCheckedChange={(checked) => onRelease([key], checked === true)}
                  aria-label={t('import.screened.release', { path })}
                  data-attr="page-import-release"
                  data-testid="page-import-release"
                />
                <span className="min-w-0 flex-1">
                  <span className="block [overflow-wrap:anywhere]">{path}</span>
                  <span className="block opacity-80">{matches.map((match) => describeNameMatch(match, tFiles)).join(' · ')}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}
