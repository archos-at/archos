import type { en } from '../../en'

export const memory: typeof en.helpPages.features.memory = {
  personal: {
    summary: '{productName} merkt sich, wie Sie arbeiten, und nur Sie sehen diese Notizen.',
    when: [
      'Sie wollen Antworten immer knapp und mit Fundstelle.',
      'Sie sind im Büro für die Ausschreibungen zuständig und möchten das nicht jedes Mal erklären.',
      'Eine alte Angabe über Sie stimmt nicht mehr und soll weg.',
    ],
    steps: [
      'Öffnen Sie im Benutzermenü [[nav.userMenu.memory]].',
      'Wählen Sie [[personalMemory.add]], schreiben Sie einen Satz und wählen Sie [[personalMemory.addSubmit]].',
      'Notizen können Sie anheften, bearbeiten oder entfernen.',
    ],
    ask: 'Merk dir, dass ich Antworten knapp und mit Quelle haben will.',
  },
  project: {
    summary: 'Entscheidungen und Eigenheiten eines Projekts festhalten, damit alle im Team und {productName} davon wissen.',
    when: [
      'Der Bauherr hat in der Besprechung die Fassade entschieden.',
      'Jemand steigt neu ins Projekt ein und soll das Wichtigste wissen.',
      'Eine alte Annahme gilt nicht mehr und soll nicht weiter verwendet werden.',
    ],
    steps: [
      'Öffnen Sie die [[nav.sections.settings]] und dort [[settings.project.nav.memory]].',
      'Wählen Sie [[projects.memory.addMemory]] und schreiben Sie eine kurze, in sich verständliche Notiz.',
      'Prüfen Sie, was {productName} selbst notiert hat, und bestätigen Sie Richtiges mit [[projects.memory.confirm]].',
      'Falsches bearbeiten oder entfernen Sie, wenn Sie im Projekt bearbeiten dürfen.',
    ],
    ask: 'Halt für dieses Projekt fest, dass die Fassade in Lärche ausgeführt wird.',
  },
}
