import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_VIEWS, type AppViewName } from '@/lib/agent-api/catalog/app-views'
import { McpAppsPreview } from './preview'

async function viewDocuments(): Promise<Record<AppViewName, string> | null> {
  try {
    const built = await Promise.all(APP_VIEWS.map(async (view) => [view.name, await readFile(join(process.cwd(), 'mcp-app-views', view.file), 'utf8')] as const))
    return Object.fromEntries(built) as Record<AppViewName, string>
  } catch {
    return null
  }
}

export default async function McpAppsPreviewPage() {
  const documents = await viewDocuments()
  if (!documents) {
    return (
      <main className="p-8 text-sm">
        The views are not built. Run <code>bun run build:mcp-apps</code> in <code>apps/workspace</code>.
      </main>
    )
  }
  return <McpAppsPreview documents={documents} />
}
