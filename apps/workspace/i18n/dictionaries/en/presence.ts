export const presence = {
  status: {
    connected: 'Connected',
    reconnecting: 'Connection interrupted',
    offline: 'No connection',
    signedOut: 'You are signed out',
  },
  offlineKeepsOpen: 'No connection. What is open stays.',
  retry: 'Try again',
  tooltip: {
    connected: 'You are connected. Everything is up to date.',
    reconnecting: 'The server is not answering right now. Retrying on its own.',
    offline: 'This device has no network. The page reconnects on its own once it is back.',
    signedOut: 'Your sign-in has expired. Changes are saved only after you sign in again.',
  },
  signedOut: {
    title: 'You are signed out',
    description:
      'Your sign-in has expired. Sign in again in a new tab. This page stays open with everything you typed, and carries on from here afterwards.',
    descriptionInside: 'Sign in again, and this continues here.',
    signIn: 'Sign in',
    later: 'Later',
  },
  signedIn: {
    title: 'You are signed in again',
    description: 'You can close this tab and carry on in the previous one.',
    home: 'Back to home',
  },
  piloti: {
    onBehalfOf: '{productName} · for {name}',
    forSuffix: '· for {name}',
    reading: 'reading page {page}',
  },
}
