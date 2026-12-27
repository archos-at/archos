import type { en } from '../../en'

export const automation: typeof en.helpPages.features.automation = {
  tasks: {
    summary: 'Wiederkehrende Arbeit einmal beschreiben und {productName} nach Plan erledigen lassen.',
    when: [
      'Jeden Montag sollen die offenen Punkte des Projekts zusammengefasst sein, bevor die Baubesprechung beginnt.',
      'Sobald neue Pläne eines Fachplaners ankommen, wollen Sie sie mit dem letzten Stand abgeglichen haben.',
      'Am Tag vor der Abgabe soll noch einmal geprüft werden, ob alle Unterlagen beisammen sind.',
    ],
    steps: [
      'Öffnen Sie im Projekt [[nav.sections.automation]] und wählen Sie [[tasks.create.task]].',
      'Ein Chat öffnet sich. Sagen Sie dort, was erledigt werden soll und was dabei herauskommen soll.',
      'Prüfen Sie die Karte mit Auftrag, Grundlagen, Ergebnis und Freigabe und wählen Sie [[tasks.proposal.createAndStart]] oder [[tasks.proposal.createOnly]].',
      'Jeder Lauf ist ein eigener Chat. Fehlt {productName} etwas, fragt es dort nach und wartet auf Ihre Antwort.',
      'Ein Ergebnis, das eine Freigabe braucht, wird erst mit [[tasks.approval.approve]] im Projekt abgelegt.',
      'Wer im Projekt arbeiten darf, kann Automatisierungen anlegen. Einen Zeitplan einrichten können nur Personen mit der Rolle Administrator.',
    ],
    ask: 'Prüf jeden Montag um 7 Uhr die offenen Punkte in diesem Projekt und fass sie mir zusammen.',
  },
  skills: {
    summary: 'Einmal aufschreiben, wie eine Arbeit erledigt werden soll, damit {productName} sich jedes Mal daran hält.',
    when: [
      'Ihr Büro schreibt Protokolle immer nach demselben Aufbau.',
      'Vor jeder Planausgabe prüfen Sie dieselben Punkte am Plankopf.',
      'Eine neue Kollegin soll Angebote so vorbereiten, wie es im Büro üblich ist.',
    ],
    steps: [
      'Öffnen Sie im Projekt [[nav.sections.settings]] und dann [[settings.project.nav.skills]].',
      'Wählen Sie [[skills.toolbox.newSkill]].',
      'Geben Sie Name und Beschreibung ein und schreiben Sie die Schritte so, wie Sie sie einer Kollegin erklären würden.',
      'Lassen Sie den Entwurf mit [[skills.editor.review.action]] prüfen und speichern Sie ihn.',
      'Eigene Skills gibt es auch in Ihrem Profil. Skills für ein Projekt kann nur anlegen, wer dort die Rolle Administrator hat.',
    ],
    ask: 'Mach aus unserem Ablauf für Besprechungsprotokolle einen Skill für dieses Projekt.',
  },
}
