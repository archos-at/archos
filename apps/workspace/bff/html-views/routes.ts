export const HTML_VIEW_ROUTES = [
  '/api/conversations/:id/draft/view',
  '/api/documents/:id/view',
  '/dev/html-views/frame',
] as const

export const APP_PAGE_POLICY = "frame-src 'self' blob:"

export const VIEW_LIBRARIES_ROUTE = '/view-libs/:path*'

/** A saved view keeps the version it was drawn with, and only the newest one is staged. */
export const ANY_VIEW_LIBRARY_VERSION = {
  source: '/view-libs/:name@:version/:path*',
  destination: '/view-libs/:name/:path*',
}
