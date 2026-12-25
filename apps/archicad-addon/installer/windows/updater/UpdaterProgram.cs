using System;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;

namespace PanelSetup
{
    /// <summary>Run by the scheduled task as SYSTEM: at start-up, every hour, and whenever a person's connector asks. It takes no arguments.</summary>
    internal static class UpdaterProgram
    {
        public static int Main()
        {
            var security = new MutexSecurity();
            security.AddAccessRule(new MutexAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), MutexRights.FullControl, AccessControlType.Allow));
            security.AddAccessRule(new MutexAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), MutexRights.FullControl, AccessControlType.Allow));
            using (var single = new Mutex(false, @"Global\WorkspacePanelUpdater", out _, security))
            {
                if (!Take(single)) return 0;
                try
                {
                    MachinePlaces.Secure();
                    Log.Open(MachinePlaces.LogFile);
                    new UpdateRun().Once();
                    return 0;
                }
                catch (Exception error)
                {
                    Log.Write(error.ToString());
                    return 1;
                }
                finally
                {
                    single.ReleaseMutex();
                }
            }
        }

        private static bool Take(Mutex single)
        {
            try
            {
                return single.WaitOne(0);
            }
            catch (AbandonedMutexException)
            {
                return true;
            }
        }
    }
}
