import { citationViewerAction, runViewerActionNow, type ViewerActionOutcome } from './lib/viewer-actions'

export const showCitedInView = (cited: Parameters<typeof citationViewerAction>[0]): Promise<ViewerActionOutcome> =>
  runViewerActionNow(citationViewerAction(cited))
