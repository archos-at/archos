using System;
using System.Globalization;

namespace PanelSetup
{
    internal sealed class Texts
    {
        public string And = "";
        public string Close = "", Minimize = "", Progress = "";
        public string Found = "", FoundBody = "", FoundDemoBody = "", FoundOldTapir = "", Install = "";
        public string Details = "", Less = "", WithTapir = "", InStartMenu = "";
        public string NewFact = "", StartFact = "", UpdatesFact = "", RemoveFact = "", StartsInDemo = "";
        public string LookingLabel = "", AskingLabel = "", OpenLabel = "", StartingLabel = "", Percent = "";
        public string Brings = "", BringsWithTapir = "", WhereToRemove = "", WhereToRemoveWithTapir = "";
        public string UpdateBody = "", Update = "";
        public string Interrupted = "", InterruptedBody = "", Continue = "";
        public string RepairTitle = "", RepairBody = "", Repair = "", InstalledDemoBody = "";
        public string NewerTitle = "", NewerBody = "";
        public string Looking = "", AskingTitle = "", AskingBody = "";
        public string Working = "", WorkingBody = "";
        public string Open = "", OpenBody = "", ShowArchicad = "";
        public string None = "", NoneBody = "", LookAgain = "";
        public string TooOld = "", TooOldBody = "";
        public string TooNew = "", TooNewBody = "", OpenWorkspace = "";
        public string NoRights = "", NoRightsBody = "", Again = "";
        public string Locked = "", LockedBody = "";
        public string Full = "", FullBody = "";
        public string Damaged = "", DamagedBody = "";
        public string Busy = "", BusyBody = "";
        public string BadAddress = "", BadAddressBody = "";
        public string Failed = "", FailedBody = "";
        public string NewTapir = "", NewTapirBody = "";
        public string Done = "", DoneBody = "", OpenArchicad = "", OpenArchicadDemo = "";
        public string Starting = "", StartingBody = "";
        public string AskRemove = "", AskRemoveBody = "", Remove = "";
        public string Removing = "", RemovingBody = "", Removed = "", RemovedBody = "";
        public string RemoveOpenBody = "";
        public string UpdatesByThemselves = "";

        /// <summary>In the language of the Archicad, as its add-on speaks; in that of Windows only when none is known.</summary>
        public static Texts For(string? edition)
        {
            bool german = edition != null
                ? Array.IndexOf(Facts.GermanEditions, edition) >= 0 || edition.StartsWith("de", StringComparison.Ordinal)
                : CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "de";
            return german ? German : English;
        }

        public static readonly Texts German = new Texts
        {
            And = "und",
            Close = "Schließen",
            Minimize = "Minimieren",
            Progress = "Fortschritt",
            Looking = "Einen Moment",
            Found = "{0} gefunden",
            FoundBody = "{productName} erscheint danach als eigenes Fenster in Archicad. Ihre Projekte bleiben, wie sie sind.",
            FoundDemoBody = "Diese Vorabversion öffnen Sie im Demo-Modus, über einen neuen Eintrag im Startmenü. Ihr gewohntes Archicad bleibt, wie es war.",
            FoundOldTapir = "Ihr älteres Tapir wird miterneuert. Entfernen Sie {productName} wieder, kommt es zurück.",
            Details = "Details",
            Less = "Weniger",
            WithTapir = "Bringt das freie Add-on Tapir mit",
            InStartMenu = "Im Startmenü: „{0}“",
            NewFact = "Neu",
            StartFact = "Öffnen",
            UpdatesFact = "Updates",
            RemoveFact = "Entfernen",
            StartsInDemo = "Im Startmenü über „{0}“, bis {productName} bei Graphisoft angemeldet ist",
            LookingLabel = "Archicad wird gesucht",
            AskingLabel = "Wartet auf Ihr Ja",
            OpenLabel = "Wartet, bis Archicad geschlossen ist",
            StartingLabel = "Wird geöffnet",
            Percent = "{0}\u00A0%",
            Brings = "{productName}",
            BringsWithTapir = "{productName} und, für die Verbindung, das freie Add-on Tapir",
            WhereToRemove = "Einstellungen › Apps › Installierte Apps\u00A0› „{title}“",
            WhereToRemoveWithTapir = "Einstellungen › Apps › Installierte Apps\u00A0› „{title}“, Tapir geht mit",
            Install = "Installieren",
            UpdateBody = "{productName} wird auf den neuesten Stand gebracht. Ihre Anmeldung bleibt.",
            Update = "Aktualisieren",
            Interrupted = "Weiter geht’s",
            InterruptedBody = "Die Installation wurde unterbrochen. Ihrem Archicad ist nichts passiert.",
            Continue = "Fortsetzen",
            RepairTitle = "{productName} ist installiert",
            RepairBody = "Fehlt es in Archicad, richten wir es neu ein.",
            Repair = "Reparieren",
            InstalledDemoBody = "Diese Vorabversion läuft nur im Demo-Modus von Archicad.",
            NewerTitle = "{productName} ist aktuell",
            NewerBody = "Hier ist schon eine neuere Version installiert.",
            AskingTitle = "Windows fragt nach",
            AskingBody = "Wählen Sie „Ja“, damit es losgeht.",
            Working = "Wird installiert",
            WorkingBody = "{productName} zieht in Ihr Archicad ein. Das dauert nur einen Moment.",
            Open = "Archicad ist noch offen",
            OpenBody = "Speichern Sie in Ruhe und schließen Sie Archicad. Danach geht es hier von selbst weiter.",
            ShowArchicad = "Zu Archicad wechseln",
            None = "Wo ist Ihr Archicad?",
            NoneBody = "Öffnen Sie es einmal kurz, dann findet {productName} es von selbst.",
            LookAgain = "Erneut suchen",
            TooOld = "{0} ist zu alt",
            TooOldBody = "{productName} braucht Archicad {1} oder neuer. An Ihrem Archicad wurde nichts geändert.",
            TooNew = "{0} ist zu neu",
            TooNewBody = "Dafür brauchen Sie das neueste {productName}. Laden Sie es noch einmal herunter.",
            OpenWorkspace = "{productName} öffnen",
            NoRights = "Nur noch Ihr Ja",
            NoRightsBody = "Wählen Sie bei der Frage von Windows „Ja“. Verlangt es ein Kennwort, hilft Ihre IT.",
            Again = "Noch einmal",
            Locked = "Eine Datei ist belegt",
            LockedBody = "Meist prüft sie der Virenschutz. Ihr Archicad ist unverändert, in einer Minute klappt es.",
            Full = "Der Speicher ist voll",
            FullBody = "Machen Sie auf Laufwerk {0} noch {1} MB frei. Ihr Archicad ist unverändert.",
            Damaged = "Der Download ist unvollständig",
            DamagedBody = "Laden Sie {productName} noch einmal herunter. Ihr Archicad ist unverändert.",
            Busy = "{productName} wird schon installiert",
            BusyBody = "Jemand anderes installiert es gerade auf diesem Computer. Warten Sie kurz.",
            BadAddress = "Die Adresse stimmt nicht",
            BadAddressBody = "Starten Sie die Datei mit einem Doppelklick, dann passt alles.",
            Failed = "Das hat nicht geklappt",
            FailedBody = "Ihr Archicad ist unverändert. Meist genügt ein zweiter Versuch.",
            NewTapir = "Ihr Tapir ist ganz neu",
            NewTapirBody = "Damit es mit {productName} spricht, laden Sie das neueste {productName} herunter.",
            Done = "Fertig",
            DoneBody = "Öffnen Sie in Archicad ein Projekt. {productName} erscheint darin von selbst, dort melden Sie sich einmal an.",
            OpenArchicad = "{0} öffnen",
            OpenArchicadDemo = "{0} im Demo-Modus öffnen",
            Starting = "{0} startet",
            StartingBody = "Das dauert einen Moment. Öffnen Sie dann ein Projekt, {productName} erscheint darin von selbst.",
            AskRemove = "{productName} entfernen?",
            AskRemoveBody = "Archicad wird wieder, wie es vorher war. Ihre Projekte in {productName} bleiben.",
            Remove = "Entfernen",
            Removing = "Wird entfernt",
            RemovingBody = "Das dauert nur einen Moment.",
            Removed = "{productName} ist entfernt",
            RemovedBody = "Ihr Archicad ist wieder, wie es vorher war.",
            RemoveOpenBody = "Speichern Sie in Ruhe und schließen Sie Archicad. Danach wird {productName} von selbst entfernt.",
            UpdatesByThemselves = "Kommen nach der Anmeldung von selbst. Wann, entscheidet Ihr Büro; Ihre IT kann sie zurückhalten.",
        }.WithName();

        public static readonly Texts English = new Texts
        {
            And = "and",
            Close = "Close",
            Minimize = "Minimize",
            Progress = "Progress",
            Looking = "One moment",
            Found = "Found {0}",
            FoundBody = "{productName} will appear as its own window in Archicad. Your projects stay as they are.",
            FoundDemoBody = "You open this preview in demo mode, from a new entry in the start menu. Your usual Archicad stays as it was.",
            FoundOldTapir = "Your older Tapir is renewed too. Remove {productName}, and the old one comes back.",
            Details = "Details",
            Less = "Less",
            WithTapir = "Includes the free add-on Tapir",
            InStartMenu = "In the start menu: “{0}”",
            NewFact = "New",
            StartFact = "Open",
            UpdatesFact = "Updates",
            RemoveFact = "Remove",
            StartsInDemo = "In the start menu with “{0}”, until {productName} is registered with Graphisoft",
            LookingLabel = "Looking for Archicad",
            AskingLabel = "Waiting for your yes",
            OpenLabel = "Waiting for Archicad to close",
            StartingLabel = "Opening",
            Percent = "{0}%",
            Brings = "{productName}",
            BringsWithTapir = "{productName} and, for the connection, the free add-on Tapir",
            WhereToRemove = "Settings › Apps › Installed apps\u00A0› “{title}”",
            WhereToRemoveWithTapir = "Settings › Apps › Installed apps\u00A0› “{title}”, Tapir goes with it",
            Install = "Install",
            UpdateBody = "{productName} will be brought up to date. You stay signed in.",
            Update = "Update",
            Interrupted = "Let’s carry on",
            InterruptedBody = "The installation was interrupted. Nothing happened to your Archicad.",
            Continue = "Continue",
            RepairTitle = "{productName} is installed",
            RepairBody = "If it is missing in Archicad, we will set it up again.",
            Repair = "Repair",
            InstalledDemoBody = "This preview only runs in Archicad’s demo mode.",
            NewerTitle = "{productName} is up to date",
            NewerBody = "A newer version is already installed here.",
            AskingTitle = "Windows has a question",
            AskingBody = "Choose “Yes” to begin.",
            Working = "Installing",
            WorkingBody = "{productName} is moving into your Archicad. This only takes a moment.",
            Open = "Archicad is still open",
            OpenBody = "Take your time to save, then close Archicad. This continues by itself.",
            ShowArchicad = "Switch to Archicad",
            None = "Where is your Archicad?",
            NoneBody = "Open it briefly, and {productName} finds it by itself.",
            LookAgain = "Look again",
            TooOld = "{0} is too old",
            TooOldBody = "{productName} needs Archicad {1} or newer. Nothing was changed in your Archicad.",
            TooNew = "{0} is too new",
            TooNewBody = "It needs the latest {productName}. Please download it once more.",
            OpenWorkspace = "Open {productName}",
            NoRights = "Just your yes",
            NoRightsBody = "Choose “Yes” when Windows asks. If it wants a password, your IT can help.",
            Again = "Try again",
            Locked = "A file is in use",
            LockedBody = "Usually antivirus is checking it. Your Archicad is unchanged, it will work in a minute.",
            Full = "The disk is full",
            FullBody = "Free up another {1} MB on drive {0}. Your Archicad is unchanged.",
            Damaged = "The download is incomplete",
            DamagedBody = "Please download {productName} once more. Your Archicad is unchanged.",
            Busy = "{productName} is already being installed",
            BusyBody = "Someone else is installing it on this computer. Give it a moment.",
            BadAddress = "The address is not right",
            BadAddressBody = "Start the file with a double click, and everything fits.",
            Failed = "That did not work",
            FailedBody = "Your Archicad is unchanged. A second try is usually enough.",
            NewTapir = "Your Tapir is brand new",
            NewTapirBody = "To make it work with {productName}, download the latest {productName}.",
            Done = "Done",
            DoneBody = "Open a project in Archicad. {productName} appears there by itself, and you sign in once.",
            OpenArchicad = "Open {0}",
            OpenArchicadDemo = "Open {0} in demo mode",
            Starting = "{0} is starting",
            StartingBody = "This takes a moment. Then open a project, and {productName} appears there by itself.",
            AskRemove = "Remove {productName}?",
            AskRemoveBody = "Archicad goes back to how it was. Your projects in {productName} stay.",
            Remove = "Remove",
            Removing = "Removing",
            RemovingBody = "This only takes a moment.",
            Removed = "{productName} is removed",
            RemovedBody = "Your Archicad is back to how it was.",
            RemoveOpenBody = "Take your time to save, then close Archicad. {productName} is then removed by itself.",
            UpdatesByThemselves = "Arrive by themselves once you sign in. Your office chooses when; your IT can hold them back.",
        }.WithName();

        private Texts WithName()
        {
            foreach (System.Reflection.FieldInfo field in typeof(Texts).GetFields())
                if (field.GetValue(this) is string text) field.SetValue(this, text.Replace("{title}", Facts.Title).Replace("{productName}", Facts.ProductName));
            return this;
        }
    }
}
