const root = document.querySelector<HTMLElement>('[data-editions]')

function start(page: HTMLElement): void {
  const input = page.querySelector<HTMLInputElement>('input[type="date"]')!
  const today = page.querySelector<HTMLButtonElement>('[data-today]')!
  const dated = [...page.querySelectorAll<HTMLElement | SVGElement>('[data-from]')]

  const localDay = (day: Date) => new Date(day.getTime() - day.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)

  const show = (day: string): void => {
    for (const element of dated) {
      const { from = '', to } = element.dataset
      element.toggleAttribute('hidden', !(from <= day && (!to || day < to)))
    }
  }

  const change = (): void => {
    if (input.value) show(input.value)
  }

  input.addEventListener('input', change)
  today.addEventListener('click', () => {
    input.value = localDay(new Date())
    change()
  })
}

if (root) start(root)
