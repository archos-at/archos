export function asksFromPhone(headers: Pick<Headers, 'get'>): boolean {
  const hint = headers.get('sec-ch-ua-mobile')
  if (hint) return hint === '?1'
  return /iPhone|iPod|Android.+Mobile/.test(headers.get('user-agent') ?? '')
}
