import type { en } from '../../en'

export const office: typeof en.helpPages.features.office = {
  admin: {
    summary: 'Personen, Rollen und die Einstellungen verwalten, die für das ganze Büro gelten.',
    when: [
      'Am Montag fängt jemand neu an und braucht Zugang.',
      'Das Praktikum soll nur bestimmte Dinge dürfen.',
      'Eine hochgeladene Datei wurde zurückgehalten, weil sie sensible Daten enthält.',
    ],
    steps: [
      'Öffnen Sie über Ihr Konto [[nav.userMenu.organization]].',
      'Unter [[organization.nav.access]] sehen Sie alle Personen und ihre Rollen.',
      'Geben Sie dort eine E-Mail-Adresse ein, wählen Sie die Rolle und auf Wunsch ein Projekt, das der Person mit dem Beitritt offensteht. Wählen Sie dann [[organization.invite.submit]].',
      'Weitere Projekte öffnen Sie der neuen Person in den Projekteinstellungen unter den Mitgliedern.',
      'Diese Verwaltung steht nur Administratorinnen und Administratoren oder Personen mit der passenden Rolle offen.',
    ],
  },
  appearance: {
    summary: 'Logo, Farben und Schrift festlegen, damit neue Dateien nach Ihrem Büro aussehen.',
    when: [
      'Ein Bericht an den Bauherrn soll Ihr Logo tragen und nicht nach Standard aussehen.',
      'Ihr Büro hat ein neues Briefpapier, und neue Dateien sollen ihm folgen.',
      'Ein Projekt mit eigenem Auftritt braucht ein abweichendes Aussehen.',
    ],
    steps: [
      'Öffnen Sie [[nav.userMenu.organization]] und dann [[organization.nav.design]].',
      'Beginnen Sie mit Ihrem Briefpapier als Word, PowerPoint oder PDF, oder legen Sie Logo und Farben selbst fest.',
      'Bestehende Angaben ändern Sie direkt auf der Seite und wählen dann [[designSystems.save]].',
      'Laden Sie eine Beispieldatei, um das Ergebnis zu sehen.',
      'Ändern kann das nur, wer das Erscheinungsbild des Büros verwalten darf.',
    ],
    ask: 'Gib unserem Büro ein eigenes Erscheinungsbild, übernommen aus der angehängten Datei.',
  },
}
