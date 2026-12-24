using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;

namespace PanelSetup
{
    /// <summary>Which moment follows which. Every trouble ends on a way on, and nothing the person presses can do harm.</summary>
    internal sealed class Conversation
    {
        private const int StartingTime = 60_000;
        private const string DownloadPage = "/app/profile#cad-connection";
        private readonly SetupWindow window;
        private Texts texts = Texts.For(null);
        private readonly Options options;
        private IReadOnlyList<Archicad> archicads = Array.Empty<Archicad>();
        private Func<Task> next = () => Task.CompletedTask;
        private bool closed;

        public Conversation(SetupWindow window, Options options)
        {
            this.window = window;
            this.options = options;
            window.Closed += (_, _) => closed = true;
            window.Chosen += async () =>
            {
                Func<Task> chosen = next;
                next = () => Task.CompletedTask;
                await chosen();
            };
        }

        public int ExitCode { get; private set; } = new Result(Outcome.Cancelled).ExitCode(false);

        public async Task Begin()
        {
            Task<ArchicadSearch> search = Search();
            if (await Task.WhenAny(search, Task.Delay(700)) != search) window.Show(Screen.Looking(texts));
            if (options.Remove)
            {
                ArchicadSearch found = await search;
                archicads = found.Supported;
                SpeakAs(found);
                Offer(Screen.AskRemove(texts), Work);
                return;
            }
            await Meet(await search);
        }

        private static Task<ArchicadSearch> Search() => Task.Run(() => ArchicadSearch.Run());

        private void SpeakAs(ArchicadSearch search)
        {
            texts = Texts.For(search.Edition);
            window.Speak(texts);
        }

        private void Offer(Screen screen, Func<Task> chosen)
        {
            next = chosen;
            window.Show(screen);
        }

        private Task Close()
        {
            window.Close();
            return Task.CompletedTask;
        }

        private async Task Meet(ArchicadSearch search)
        {
            SpeakAs(search);
            archicads = search.Supported;
            if (archicads.Count > 0)
            {
                await Greet();
                return;
            }
            int newest = search.Unsupported.FirstOrDefault();
            if (newest > Facts.LastArchicad) Offer(Screen.TooNew(texts, newest), OpenDownloadPage);
            else if (newest > 0) Offer(Screen.TooOld(texts, newest), Close);
            else Offer(Screen.None(texts), LookOnce);
            await KeepLooking();
        }

        private async Task LookOnce()
        {
            window.Show(Screen.Looking(texts));
            await Task.Delay(400);
            await Meet(await Search());
        }

        /// <summary>Notices an Archicad that is opened or installed while the window waits.</summary>
        private async Task KeepLooking()
        {
            Func<Task> waitingFor = next;
            while (!closed && next == waitingFor)
            {
                await Task.Delay(1500);
                ArchicadSearch search = await Search();
                if (closed || next != waitingFor || search.Supported.Count == 0) continue;
                await Meet(search);
                return;
            }
        }

        private async Task Greet()
        {
            var here = await Task.Run(() => new
            {
                Installed = UninstallEntry.InstalledVersion,
                Complete = archicads.All(one => Directory.Exists(one.Panel)),
                Interrupted = archicads.Any(one => one.WasInterrupted),
                OldTapir = archicads.SelectMany(Tapir.Foreign).Any(Tapir.IsTooOld),
                BringsTapir = archicads.Any(one => Tapir.Foreign(one).Count == 0),
            });
            int age = Version.TryParse(here.Installed, out Version found) ? found.CompareTo(new Version(Facts.Version)) : -1;
            if (here.Interrupted) Offer(Screen.Interrupted(texts), Work);
            else if (here.Installed == null) Offer(Screen.Ready(texts, archicads, here.OldTapir, here.BringsTapir), Work);
            else if (age > 0) Offer(Screen.Newer(texts, archicads[0].Version), OpenArchicad);
            else if (age < 0 || !here.Complete || here.OldTapir) Offer(Screen.Update(texts, archicads, here.OldTapir), Work);
            else if (Facts.OnlyInDemoMode) Offer(Screen.InstalledDemo(texts, archicads[0].Version), OpenArchicad);
            else Offer(Screen.Repair(texts), Work);
        }

        private async Task Work()
        {
            window.Show(Worker.IsAdministrator ? Screen.Working(texts, options.Remove, 0) : Screen.Asking(texts));
            if (options.Remove) await Task.Run(() => OwnConnection.End(archicads));
            Result result = await Worker.Run(options.WithTapirRenewed(), line => window.Dispatcher.Invoke(() => Heard(line)));
            ExitCode = result.ExitCode(options.Remove);
            if (closed) return;
            next = () => Task.CompletedTask;
            window.ComeForward();
            if (result.Outcome == Outcome.Done || result.Outcome == Outcome.UnsuitableTapir)
                await Task.Run(options.Remove ? PersonalSettings.Restore : (Action)PersonalSettings.Adjust);
            switch (result.Outcome)
            {
                case Outcome.Done when options.Remove: Offer(Screen.Removed(texts), Close); break;
                case Outcome.Done: Offer(Screen.Done(texts, archicads[0].Version), OpenArchicad); break;
                case Outcome.UnsuitableTapir:
                case Outcome.Damaged: Offer(Screen.Trouble(texts, result), OpenDownloadPage); break;
                case Outcome.BadAddress: Offer(Screen.Trouble(texts, result), Close); break;
                case Outcome.NoArchicad: Offer(Screen.None(texts), LookOnce); await KeepLooking(); break;
                default: Offer(Screen.Trouble(texts, result), Work); break;
            }
        }

        private void Heard(string line)
        {
            if (line == "waiting")
            {
                next = ShowArchicad;
                window.Show(Screen.Open(texts, options.Remove, RunningPrograms.HasArchicadWindow()));
            }
            else if (line == "working")
            {
                window.Show(Screen.Working(texts, options.Remove, 0));
            }
            else if (line.StartsWith("progress ", StringComparison.Ordinal))
            {
                double share = int.Parse(line.Substring("progress ".Length)) / 100.0;
                window.Show(Screen.Working(texts, options.Remove, share), share);
            }
        }

        private Task ShowArchicad()
        {
            RunningPrograms.ShowArchicad();
            next = ShowArchicad;
            return Task.CompletedTask;
        }

        /// <summary>Archicad takes its time, so the window stays until something of it can be seen.</summary>
        private async Task OpenArchicad()
        {
            window.Show(Screen.Starting(texts, archicads[0].Version));
            archicads[0].Start();
            for (int waited = 0; !closed && waited < StartingTime && !await Task.Run(RunningPrograms.IsArchicadInSight); waited += 500) await Task.Delay(500);
            if (!closed) await Close();
        }

        private Task OpenDownloadPage()
        {
            string workspace = options.Workspace != null && Options.IsWorkspaceAddress(options.Workspace) ? options.Workspace : Facts.DefaultWorkspace;
            Process.Start(new ProcessStartInfo(workspace + DownloadPage) { UseShellExecute = true });
            return Close();
        }
    }
}
