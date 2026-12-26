import type { en } from '../../en'

export const projects: typeof en.helpPages.features.projects = {
  overview: {
    summary: 'Ein neues Projekt anlegen, ein laufendes öffnen und Wissen aus früheren Projekten wiederfinden.',
    when: [
      'Ein neuer Auftrag ist da, und die Unterlagen sollen an einem Ort liegen.',
      'Sie wechseln am Vormittag zwischen mehreren Baustellen und wollen rasch ins richtige Projekt.',
      'Sie wissen, dass das Büro ein Detail schon einmal gelöst hat, aber nicht mehr, in welchem Projekt.',
    ],
    steps: [
      'Öffnen Sie die [[projects.portfolio.title]] und suchen Sie nach Name, Ort oder Bauherr.',
      'Ein Klick auf ein Projekt öffnet es.',
      'Für ein neues Projekt wählen Sie [[projects.dialog.newProject]], geben den Namen ein und bestätigen mit [[projects.form.submit]].',
    ],
    ask: 'Such in unseren anderen Projekten, wie wir den Attikaanschluss beim Flachdach gelöst haben.',
  },
  setup: {
    summary: 'Die Unterlagen übergeben und aus ihnen den Steckbrief des Projekts aufbauen lassen.',
    when: [
      'Sie übernehmen ein Projekt, dessen Ordner über Monate gewachsen ist.',
      'Der Bauherr hat ein Paket mit Plänen und Bescheiden geschickt, und Sie brauchen rasch einen Überblick.',
    ],
    steps: [
      'Nach dem Anlegen prüfen Sie die Angaben zum Projekt, tragen Beteiligte ein und wählen [[intakeProjectStep.next]].',
      'Mit [[intakeFilingStep.choose.pickFolder]] übergeben Sie den ganzen Projektordner. {productName} wählt vor, was hochgeladen wird; mit [[intakeFilingStep.choice.adjust]] ändern Sie das.',
      'Beantworten Sie die Rückfragen oder überspringen Sie sie, und prüfen Sie zum Schluss den Steckbrief.',
      'Mit [[intakeShell.head.later]] schließen Sie die Einrichtung jederzeit und machen später in der Projektübersicht weiter.',
    ],
    ask: 'Sag mir, was in der Einrichtung dieses Projekts noch fehlt, und trag ein, was in den Unterlagen steht.',
  },
  settings: {
    summary: 'Name, Briefing und Status eines Projekts pflegen und ähnliche Projekte ansehen.',
    when: [
      'Der Bauherr hat das Vorhaben umbenannt.',
      'Ein Projekt ruht, weil die Finanzierung noch offen ist.',
      'Die Übergabe ist erledigt, und das Projekt soll als Referenz erhalten bleiben.',
    ],
    steps: [
      'Öffnen Sie im Projekt [[nav.sections.settings]] in der Seitenleiste.',
      'Dort sehen Sie Name, Briefing und ähnliche Projekte und öffnen, was Sie ändern wollen.',
      'Wer den Status ändern darf, findet darunter [[projects.lifecycle.card.pause]] und [[projects.lifecycle.card.close]].',
    ],
  },
  members: {
    summary: 'Festlegen, wer aus dem Büro in einem Projekt lesen, arbeiten oder verwalten darf.',
    when: [
      'Eine Kollegin steigt in der Ausführungsplanung ein.',
      'Ein Praktikant soll die Unterlagen lesen, aber nichts ändern.',
    ],
    steps: [
      'Wer das Projekt verwaltet, öffnet [[nav.sections.settings]] und dann [[settings.project.members.title]].',
      'Wählen Sie [[members.invite.title]], suchen Sie die Person und weisen Sie ihr eine Rolle zu.',
      'Die Rolle lässt sich später direkt in der Liste ändern oder entziehen.',
    ],
  },
  usage: {
    summary: 'Sehen, wie viel ein Projekt verbraucht hat, und ihm ein eigenes Limit geben.',
    when: [
      'Sie wollen vor Monatsende wissen, wie viel im Projekt noch möglich ist.',
      'Ein Projekt mit festem Honorar soll nicht über ein bestimmtes Maß hinaus verbrauchen.',
    ],
    steps: [
      'Wer das Budget verwaltet, öffnet [[nav.sections.settings]] und dann [[settings.project.nav.usage]].',
      'Sie sehen den Verbrauch von heute und von diesem Monat.',
      'Mit [[settings.project.usage.setLimit]] begrenzen Sie dieses Projekt innerhalb des Limits der Organisation.',
    ],
  },
}
