const COVER = 'ui-cover'

addEventListener('pageswap', (event) => {
  const next = (event as Event & { activation?: { entry?: { url: string | null } } }).activation?.entry?.url
  if (!next) return
  const { pathname } = new URL(next)
  for (const card of document.querySelectorAll<HTMLAnchorElement>('.ui-post a[href]')) {
    const media = card.querySelector<HTMLElement>('.ui-post-media')
    if (media) media.style.viewTransitionName = card.pathname === pathname ? COVER : ''
  }
})
