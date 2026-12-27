using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;

namespace PanelSetup
{
    internal sealed class Removal
    {
        private readonly Progress progress;

        public Removal(Progress progress)
        {
            this.progress = progress;
        }

        public Result Run()
        {
            IReadOnlyList<Archicad> archicads = ArchicadSearch.Run().Supported;
            if (!progress.WaitUntilClosed(archicads)) return new Result(Outcome.ArchicadOpen);
            foreach (Archicad archicad in archicads) RunningPrograms.LetConnectorLeave(archicad.Panel);
            foreach (Archicad archicad in archicads) archicad.Recover();
            progress.Report(0.2);
            SetAside(archicads.Where(one => Directory.Exists(one.Panel)));
            progress.EndOwnConnection(archicads);
            Tapir.Remove();
            progress.Report(0.6);
            foreach (Archicad archicad in archicads) Disk.DeleteFolder(archicad.Workshop);
            DemoShortcut.DeleteAll();
            StopUpdates();
            RemoveProgram();
            Disk.DeleteFolder(MachinePlaces.Root);
            Publisher.Forget();
            UninstallEntry.Delete();
            progress.Report(1);
            return new Result(Outcome.Done);
        }

        /// <summary>All of them or none: a folder that is held stops the removal before anything is gone.</summary>
        private static void SetAside(IEnumerable<Archicad> archicads)
        {
            var moved = new Stack<Archicad>();
            try
            {
                foreach (Archicad archicad in archicads)
                {
                    Disk.MoveFolder(archicad.Panel, archicad.Previous);
                    moved.Push(archicad);
                }
            }
            catch (Exception)
            {
                foreach (Archicad archicad in moved) archicad.Recover();
                throw;
            }
        }

        private static void StopUpdates()
        {
            try
            {
                UpdaterTask.Remove();
            }
            catch (Exception error) when (error is System.Runtime.InteropServices.COMException || error is TargetInvocationException)
            {
                Log.Write("The updater's task could not be taken away: " + error);
            }
        }

        /// <summary>A running program cannot be deleted, but it can be moved out of the way until the next start of Windows.</summary>
        private static void RemoveProgram()
        {
            string running = Assembly.GetExecutingAssembly().Location;
            if (running.StartsWith(UninstallEntry.Folder + "\\", StringComparison.OrdinalIgnoreCase))
            {
                string aside = Path.Combine(Path.GetPathRoot(running), "Windows", "Temp", "remove-" + Guid.NewGuid().ToString("N") + ".exe");
                try
                {
                    File.Move(running, aside);
                    Disk.DeleteLater(aside);
                }
                catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
                {
                    Log.Write(error.Message);
                }
            }
            Disk.DeleteFolder(UninstallEntry.Folder);
        }
    }
}
