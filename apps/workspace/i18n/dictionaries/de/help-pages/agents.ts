import type { en } from '../../en'

export const agents: typeof en.helpPages.features.agents = {
  own_agents: {
    summary: 'Ihren eigenen Assistenten wie Claude, ChatGPT oder Cursor mit Ihren Rechten in {productName} arbeiten lassen.',
    when: [
      'Sie arbeiten ohnehin in einem anderen Assistenten und wollen dort auf die Unterlagen eines Projekts zugreifen.',
      'Beim Schreiben eines Angebots soll Ihr Assistent nachsehen, was im Projekt dazu abgelegt ist.',
    ],
    steps: [
      'Öffnen Sie Ihr Profil und suchen Sie den Bereich [[profile.connectAgent.title]].',
      'Kopieren Sie die angezeigte Adresse und wählen Sie Ihr Programm aus, um die Anleitung dafür zu sehen.',
      'Tragen Sie die Adresse dort ein und melden Sie sich mit Ihrem Konto an.',
      'Fehlt die Adresse, ist der Zugang für Ihr Büro noch nicht eingeschaltet.',
    ],
  },
}
