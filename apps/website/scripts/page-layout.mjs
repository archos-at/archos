/** Runs in the page: what makes a phone lay the site out off-centre, and motion a reveal replaces. */
export function layoutFaults(width) {
  const name = (el) => `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}`
  const faults = []
  if (document.documentElement.scrollWidth > width) {
    const wide = [...document.body.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > width + 1).slice(0, 3)
    faults.push(`page is ${document.documentElement.scrollWidth}px wide on a ${width}px screen: ${wide.map(name).join(', ')} reaches past it`)
  }
  for (const block of document.querySelectorAll('[data-reveal]:not([data-reveal="parts"])')) {
    const reveal = block.getAttribute('data-reveal')
    block.removeAttribute('data-reveal')
    const { transitionDuration, transitionProperty } = getComputedStyle(block)
    block.setAttribute('data-reveal', reveal)
    if (transitionDuration.split(',').some((time) => parseFloat(time) > 0)) {
      faults.push(`${name(block)} transitions ${transitionProperty} and carries data-reveal, whose transition replaces it: put data-reveal on a wrapper`)
    }
  }
  return faults
}
