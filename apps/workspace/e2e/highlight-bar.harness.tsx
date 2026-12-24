import { createRoot } from 'react-dom/client'
import { CHAT_COLUMN, THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { HighlightInProgram } from '@/features/cad/components/highlight-in-program'
import { I18nProvider } from '@/i18n'

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <I18nProvider initialLocale="de" fixedLocale>
      <main className={CHAT_COLUMN}>
        <div className={`${THREAD_COLUMN} ${THREAD_GUTTER} pb-2`}>
          <HighlightInProgram projectId="p1" projectKey="model-1" />
        </div>
      </main>
    </I18nProvider>,
  )
