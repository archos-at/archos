import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { McpAppsPreview } from './preview'

async function viewDocument(file: string): Promise<string | null> {
  try {
    return await readFile(join(process.cwd(), 'mcp-app-views', file), 'utf8')
  } catch {
    return null
  }
}

export default async function McpAppsPreviewPage() {
  const [proposalHtml, answerHtml] = await Promise.all([viewDocument('proposal-card.html'), viewDocument('answer-card.html')])
  if (!proposalHtml && !answerHtml) {
    return (
      <main className="p-8 text-sm">
        The views are not built. Run <code>bun run build:mcp-apps</code> in <code>apps/workspace</code>.
      </main>
    )
  }
  return <McpAppsPreview proposalHtml={proposalHtml} answerHtml={answerHtml} />
}
