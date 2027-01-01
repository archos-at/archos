import { createRoot } from 'react-dom/client'
import { ChatThinking } from '@/features/chat/components/ChatThinking'
import { I18nProvider } from '@/i18n'
import { foldScene } from '@/test-utils/work-list-scenes'
import { call } from '@/test-utils/work-list-scene-steps'

const failing = (id: string, at: number) => call(id, at, 300, { round: 1, verb: 'workspace', target: 'cad-read', status: 'error', failure: 'unavailable' })

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <I18nProvider initialLocale="de">
      <ChatThinking steps={foldScene([...failing('call:a', 100), ...failing('call:b', 120)])} isThinking={false} />
    </I18nProvider>
  )
