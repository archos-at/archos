'use client'

import type { JSX } from 'react'
import { Suspense } from 'react'

import { AppShellChrome } from '@/components/shell/app-shell-chrome'
import { ShellContent } from '@/components/shell/shell-content'
import { PageHeader } from '@/components/ui/page-header'
import { SearchWithServer } from '@/features/file-server'
import { SearchBackLink } from '@/features/search'
import { NO_TOURS } from '@/lib/onboarding/product-tour'
import { I18nProvider, useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'

function SearchPageBody(): JSX.Element {
  const t = useTranslations(searchCopy)
  return (
    <ShellContent width="page">
      <Suspense fallback={null}>
        <SearchBackLink className="touch-target mb-4" />
      </Suspense>
      <PageHeader className="mb-6" title={t('title')} />
      <Suspense fallback={null}>
        <SearchWithServer surface={{ kind: 'office' }} currentUserId="user_lena" autoFocus />
      </Suspense>
    </ShellContent>
  )
}

export default function SearchShellPreview(): JSX.Element {
  return (
    <I18nProvider initialLocale="de">
      <AppShellChrome
        projects={[]}
        user={{ name: 'Lena Huber', email: 'lena.huber@example.at' }}
        organizationName="Musterarchitektur ZT GmbH"
        authRequired={false}
        canManageOrganization
        canManagePlatform={false}
        canAccessOfficeShelf
        canAccessInbox
        showAutomation={false}
        tours={NO_TOURS}
        overlay={null}
      >
        {/* The `(shell)` layout's own `<main>`, as it sets it. */}
        <main id="main-content" tabIndex={-1} className="bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          <SearchPageBody />
        </main>
      </AppShellChrome>
    </I18nProvider>
  )
}
