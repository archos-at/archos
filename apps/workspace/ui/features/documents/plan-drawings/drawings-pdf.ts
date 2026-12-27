import { toast } from 'sonner'
import type { Translator } from '@/i18n/translate'
import { downloadFetched } from '@/lib/browser-download'
import { drawingsPdfPath, PDF_REFUSALS, type PdfRefusal } from '@/lib/plan-drawings/wire'
import type { PlanDrawings } from './use-plan-drawings'

type Printed = Pick<PlanDrawings, 'documentId' | 'current' | 'olderShown'>

export const hasPrintableDrawings = ({ documentId, current, olderShown }: Printed): boolean => documentId !== null && (current.length > 0 || olderShown.size > 0)

const isRefusal = (reason: string | null): reason is PdfRefusal => (PDF_REFUSALS as readonly (string | null)[]).includes(reason)

/** Saves the plan with the drawings of its current version, and those of the older versions that lie over it. */
export async function downloadDrawingsPdf({ documentId, olderShown }: Printed, name: string, t: Translator): Promise<void> {
  if (documentId === null) return
  const made = await downloadFetched(drawingsPdfPath(documentId, olderShown), `${name}.pdf`)
  if (made.saved) return
  toast.error(t(isRefusal(made.reason) ? `preview.drawings.pdfRefused.${made.reason}` : 'preview.drawings.pdfFailed'))
}
