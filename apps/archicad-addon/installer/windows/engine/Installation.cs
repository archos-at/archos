using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace PanelSetup
{
    /// <summary>
    /// Everything is unpacked beside its destination first and then moved into place, so a fault or a power cut leaves
    /// each Archicad with the whole old state or the whole new one.
    /// </summary>
    internal sealed class Installation
    {
        private const long Reserve = 50L << 20;

        private readonly Options options;
        private readonly Progress progress;
        private readonly Stack<Action> undo = new Stack<Action>();
        private long total;
        private long written;

        public Installation(Options options, Progress progress)
        {
            this.options = options;
            this.progress = progress;
        }

        public Result Run()
        {
            if (options.Workspace != null && !Options.IsWorkspaceAddress(options.Workspace)) return new Result(Outcome.BadAddress);
            IReadOnlyList<Archicad> archicads = ArchicadSearch.Run().Supported;
            if (archicads.Count == 0) return new Result(Outcome.NoArchicad);
            if (!progress.WaitUntilClosed(archicads)) return new Result(Outcome.ArchicadOpen);
            foreach (Archicad archicad in archicads) RunningPrograms.LetConnectorLeave(archicad.Panel);
            foreach (Archicad archicad in archicads) archicad.Recover();
            try
            {
                Install(archicads);
            }
            catch (Exception error)
            {
                Log.Write(error.ToString());
                Undo();
                throw;
            }
            finally
            {
                foreach (Archicad archicad in archicads) Disk.DeleteFolder(archicad.Workshop);
            }
            foreach (Archicad archicad in archicads) DemoShortcut.Renew(archicad);
            Tapir.DropUnneeded();
            progress.Report(1);
            return archicads.SelectMany(Tapir.Foreign).Any(one => Tapir.IsTooOld(one) || Tapir.IsTooNew(one))
                ? new Result(Outcome.UnsuitableTapir)
                : new Result(Outcome.Done);
        }

        private void Install(IReadOnlyList<Archicad> archicads)
        {
            using (var payload = new Payload(Wrote))
            {
                Dictionary<Archicad, IReadOnlyList<string>> tapirs = archicads.ToDictionary(one => one, one => Tapir.Targets(one, options.RenewTapir));
                total = archicads.Sum(one => Size(payload, one, tapirs[one].Count));
                CheckSpace(archicads, payload, tapirs);
                foreach (Archicad archicad in archicads) Unpack(payload, archicad, tapirs[archicad].Count);
                PrepareRemoval(payload, archicads);
                foreach (Archicad archicad in archicads)
                {
                    Exchange(archicad);
                    for (int index = 0; index < tapirs[archicad].Count; index++)
                        undo.Push(Tapir.Put(TapirPart(archicad, index), tapirs[archicad][index]));
                }
            }
        }

        private static string PanelPart(Archicad archicad) => "panels/WorkspacePanel_AC" + archicad.Version + ".apx";

        private static string TapirPart(Archicad archicad, int index) => Path.Combine(archicad.Workshop, "tapir-" + index + ".apx");

        private static long Size(Payload payload, Archicad archicad, int tapirs) =>
            payload.SizeOf(PanelPart(archicad)) + payload.SizeOf("connector/") + tapirs * payload.SizeOf(Tapir.PayloadName(archicad.Version));

        private void CheckSpace(IReadOnlyList<Archicad> archicads, Payload payload, Dictionary<Archicad, IReadOnlyList<string>> tapirs)
        {
            foreach (IGrouping<string, Archicad> disk in archicads.GroupBy(one => Path.GetPathRoot(one.Folder).ToUpperInvariant()))
            {
                long needed = disk.Sum(one => Size(payload, one, tapirs[one].Count)) + Reserve;
                long free = new DriveInfo(disk.Key).AvailableFreeSpace;
                Log.Write(disk.Key + " needs " + needed + " bytes, has " + free);
                if (free < needed) throw new Stop(Outcome.DiskFull, disk.Key.TrimEnd('\\') + " " + ((needed - free) / 1_000_000 / 10 + 1) * 10);
            }
        }

        private void Unpack(Payload payload, Archicad archicad, int tapirs)
        {
            payload.ExtractFile(PanelPart(archicad), Path.Combine(archicad.Finished, Facts.ProductName + ".apx"));
            payload.Extract("connector/", Path.Combine(archicad.Finished, "cad-connector"));
            for (int index = 0; index < tapirs; index++) payload.ExtractFile(Tapir.PayloadName(archicad.Version), TapirPart(archicad, index));
            string settings = Path.Combine(archicad.Finished, Path.GetFileName(archicad.PanelSettings));
            if (options.Workspace != null)
                File.WriteAllText(settings, "{\"workspaceUrl\": \"" + options.Workspace + "\"}\r\n", new UTF8Encoding(false));
            else if (File.Exists(archicad.PanelSettings))
                Disk.Patiently(() => File.Copy(archicad.PanelSettings, settings, true));
        }

        /// <summary>Comes before the first change to an Archicad, so whatever happens then, the list of installed apps can remove it.</summary>
        private void PrepareRemoval(Payload payload, IReadOnlyList<Archicad> archicads)
        {
            bool first = !Directory.Exists(UninstallEntry.Folder);
            undo.Push(UninstallEntry.Keep());
            if (first) undo.Push(() => Disk.DeleteFolder(UninstallEntry.Folder));
            payload.Extract("app/", UninstallEntry.Folder);
            foreach (string old in Directory.GetFiles(UninstallEntry.Folder, "unins*")) Disk.Patiently(() => File.Delete(old));
            UninstallEntry.Write(total, archicads);
        }

        private void Exchange(Archicad archicad)
        {
            if (Directory.Exists(archicad.Panel))
            {
                Disk.MoveFolder(archicad.Panel, archicad.Previous);
                undo.Push(() => Disk.MoveFolder(archicad.Previous, archicad.Panel));
            }
            Disk.MoveFolder(archicad.Finished, archicad.Panel);
            undo.Push(() => Disk.MoveFolder(archicad.Panel, archicad.Finished));
            Log.Write("The add-on is in place: " + archicad.Panel);
        }

        private void Undo()
        {
            while (undo.Count > 0)
            {
                try
                {
                    undo.Pop()();
                }
                catch (Exception error)
                {
                    Log.Write("Could not be taken back: " + error);
                }
            }
        }

        private void Wrote(long count)
        {
            written += count;
            progress.Report(Math.Min(0.96, 0.96 * written / total));
        }
    }
}
