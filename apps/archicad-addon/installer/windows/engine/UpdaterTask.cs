using System;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security;

namespace PanelSetup
{
    /// <summary>
    /// The scheduled task that runs the updater as SYSTEM: shortly after start-up, every hour, and whenever someone on
    /// this computer starts it, which its security descriptor allows every signed-in person, so a connector can start it
    /// the moment Archicad closes. Nobody but the administrators can change it.
    /// </summary>
    internal static class UpdaterTask
    {
        public const string Program = "updater.exe";
        private const string Everyone = "D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;AU)";
        private const int CreateOrUpdate = 6;
        private const int ServiceAccount = 5;
        private const int NotFound = unchecked((int)0x80070002);

        public static string Definition(string program) =>
            "<?xml version=\"1.0\" encoding=\"UTF-16\"?>" +
            "<Task version=\"1.2\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">" +
            "<RegistrationInfo><Author>" + SecurityElement.Escape(Facts.ProductName) + "</Author>" +
            "<Description>" + SecurityElement.Escape("Installs a later " + Facts.Title + " by itself while Archicad is closed, as the office and its IT allow.") + "</Description></RegistrationInfo>" +
            "<Triggers>" +
            "<BootTrigger><Enabled>true</Enabled><Delay>PT5M</Delay></BootTrigger>" +
            "<TimeTrigger><Repetition><Interval>PT1H</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>" +
            "<StartBoundary>2026-01-01T00:00:00</StartBoundary><Enabled>true</Enabled><RandomDelay>PT10M</RandomDelay></TimeTrigger>" +
            "</Triggers>" +
            "<Principals><Principal id=\"System\"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>" +
            "<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>" +
            "<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><StartWhenAvailable>true</StartWhenAvailable>" +
            "<RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable><IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>" +
            "<AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled><Hidden>false</Hidden><RunOnlyIfIdle>false</RunOnlyIfIdle>" +
            "<WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT2H</ExecutionTimeLimit><Priority>7</Priority></Settings>" +
            "<Actions Context=\"System\"><Exec><Command>\"" + SecurityElement.Escape(program) + "\"</Command></Exec></Actions>" +
            "</Task>";

        /// <summary>Puts the task in place or renews it; an updater that runs it right now goes on.</summary>
        public static void Register(string program)
        {
            object folder = Folder();
            Call(folder, "RegisterTask", Contract.UpdaterTask, Definition(program), CreateOrUpdate, "SYSTEM", null, ServiceAccount, Everyone);
            Log.Write("The updater runs as SYSTEM: " + Contract.UpdaterTask);
        }

        /// <summary>Ends a run of the updater that is under way and takes the task away; nothing happens when there is none.</summary>
        public static void Remove()
        {
            try
            {
                object folder = Folder();
                object task = Call(folder, "GetTask", Contract.UpdaterTask)!;
                Call(task, "Stop", 0);
                Call(folder, "DeleteTask", Contract.UpdaterTask, 0);
                Log.Write("The updater's task is gone");
            }
            catch (TargetInvocationException error) when (error.InnerException is COMException found && found.HResult == NotFound)
            {
            }
        }

        private static object Folder()
        {
            object service = Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service", true));
            Call(service, "Connect");
            return Call(service, "GetFolder", "\\")!;
        }

        private static object? Call(object target, string member, params object?[] arguments) =>
            target.GetType().InvokeMember(member, BindingFlags.InvokeMethod, null, target, arguments);
    }
}
