using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;

namespace PanelSetup
{
    internal static class Program
    {
        [STAThread]
        public static int Main(string[] arguments)
        {
            Options options = Options.Read(arguments);
            if (options.WorkFor != null) return Worker.Serve(options);
            if (options.Quiet) return RunQuietly(options, arguments);

            using (var shown = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\WorkspacePanelSetupWindow", out bool first))
            {
                if (!first)
                {
                    SetupWindow.LetOtherComeForward();
                    shown.Set();
                    return 0;
                }
                return SetupWindow.Run(options, shown);
            }
        }

        private static int RunQuietly(Options options, string[] arguments)
        {
            if (!Worker.IsAdministrator)
            {
                if (options.Remove) EndOwnConnectionUnlessOpen(ArchicadSearch.Run().Supported);
                return Worker.RunElevated("\"" + string.Join("\" \"", arguments) + "\"");
            }
            Result result = Work.Run(options, new NoProgress());
            bool personal = !options.Update && !Worker.IsSystem;
            if (personal && (result.Outcome == Outcome.Done || result.Outcome == Outcome.UnsuitableTapir))
            {
                if (options.Remove) PersonalSettings.Restore();
                else PersonalSettings.Adjust();
            }
            return result.ExitCode();
        }

        private static void EndOwnConnectionUnlessOpen(IReadOnlyList<Archicad> archicads)
        {
            if (!archicads.Any(one => one.IsOpen())) OwnConnection.End(archicads);
        }
    }
}
