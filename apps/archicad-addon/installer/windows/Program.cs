using System;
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
            if (options.Quiet) return RunQuietly(options);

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

        /// <summary>Without the rights Windows asks once, and an administrator's process does the work: the person's sign-in and settings stay with this one.</summary>
        private static int RunQuietly(Options options)
        {
            Result result = Worker.IsAdministrator
                ? Work.Run(options, new NoProgress())
                : Worker.Run(options, _ => { }, () => OwnConnection.End(ArchicadSearch.Run().Supported)).GetAwaiter().GetResult();
            bool personal = !options.Update && !Worker.IsSystem;
            if (personal && (result.Outcome == Outcome.Done || result.Outcome == Outcome.UnsuitableTapir))
            {
                if (options.Remove) PersonalSettings.Restore();
                else PersonalSettings.Adjust();
            }
            return result.ExitCode();
        }
    }
}
