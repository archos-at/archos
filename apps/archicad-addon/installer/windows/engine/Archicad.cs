using System;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace PanelSetup
{
    internal sealed class Archicad
    {
        public Archicad(int version, string folder, string addOns)
        {
            Version = version;
            Folder = folder;
            AddOns = addOns;
            Workspace = OwnConnection.AddressIn(Panel) ?? OwnConnection.AddressIn(Previous);
        }

        public int Version { get; }
        public string Folder { get; }
        public string AddOns { get; }

        /// <summary>The address its panel uses, read when it was found: a removal takes the panel away before it reports.</summary>
        public string? Workspace { get; }

        public string Program => Path.Combine(Folder, "Archicad.exe");
        public string Panel => Path.Combine(AddOns, "WorkspacePanel");
        public string PanelSettings => Path.Combine(Panel, "installation.json");

        /// <summary>On the same disk as the Add-Ons folder but outside it, so Archicad never loads something half finished.</summary>
        public string Workshop => Path.Combine(Folder, "WorkspacePanel.setup");
        public string Finished => Path.Combine(Workshop, "finished");
        public string Previous => Path.Combine(Workshop, "previous");

        public bool WasInterrupted => Directory.Exists(Workshop);

        /// <summary>Brings back what an interrupted run had already moved away.</summary>
        public void Recover()
        {
            if (!WasInterrupted) return;
            Log.Write("An earlier run was interrupted in " + Folder);
            if (Directory.Exists(Previous) && !Directory.Exists(Panel)) Disk.MoveFolder(Previous, Panel);
            Disk.DeleteFolder(Workshop);
        }

        /// <summary>Through the desktop, so that Archicad starts as the person even if this program was started as an administrator.</summary>
        public void Start()
        {
            if (Facts.OnlyInDemoMode) Process.Start(Program, "-DEMO");
            else Process.Start(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "\"" + Program + "\"");
        }

        public bool IsOpen()
        {
            try
            {
                new FileStream(Program, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete).Dispose();
                return false;
            }
            catch (IOException)
            {
                return File.Exists(Program);
            }
            catch (UnauthorizedAccessException)
            {
                return RunningPrograms.Paths().Any(one => string.Equals(one, Program, StringComparison.OrdinalIgnoreCase));
            }
        }
    }
}
