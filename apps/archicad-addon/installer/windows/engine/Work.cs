using System;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;

namespace PanelSetup
{
    /// <summary>The installation or removal itself, one at a time on a computer.</summary>
    internal static class Work
    {
        public static Result Run(Options options, Progress progress)
        {
            string? kept = InstallRecord.KeptId();
            Result result = Attempt(options, progress);
            DateTime at = DateTime.UtcNow;
            InstallReport.Send(result, options, InstallRecord.Write(result, options, at, kept), at);
            return result;
        }

        private static Result Attempt(Options options, Progress progress)
        {
            Log.Open(options.LogFile, options.Remove);
            foreach (string unknown in options.Unknown) Log.Write("Not a known switch: " + unknown);
            using (Mutex single = OnlyOne())
            {
                if (!Take(single)) return Ended(new Result(Outcome.AlreadyRunning));
                try
                {
                    return Ended(options.Remove ? new Removal(progress).Run() : new Installation(options, progress).Run());
                }
                catch (Stop stop)
                {
                    return Ended(stop.Result);
                }
                catch (Exception error)
                {
                    Log.Write(error.ToString());
                    return Ended(new Result(Outcome.Failed, InstallReport.Reason(error)));
                }
                finally
                {
                    single.ReleaseMutex();
                }
            }
        }

        private static Result Ended(Result result)
        {
            Log.Write("Ended: " + result.Outcome + " " + result.Detail);
            return result;
        }

        private static Mutex OnlyOne()
        {
            var everyone = new MutexSecurity();
            everyone.AddAccessRule(new MutexAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), MutexRights.FullControl, AccessControlType.Allow));
            return new Mutex(false, @"Global\WorkspacePanelSetup", out _, everyone);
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
