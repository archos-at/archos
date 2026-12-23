using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;

namespace PanelSetup
{
    /// <summary>
    /// The window belongs to the person, the work needs an administrator: a second, windowless process of this program
    /// does it and reports back over a pipe. If the window goes while Archicad is still open, so does the worker.
    /// </summary>
    internal static class Worker
    {
        private const int DeclinedByPerson = 1223;

        public static bool IsAdministrator
        {
            get
            {
                using (WindowsIdentity me = WindowsIdentity.GetCurrent()) return new WindowsPrincipal(me).IsInRole(WindowsBuiltInRole.Administrator);
            }
        }

        /// <summary>Runs in the window's process. <paramref name="heard"/> gets every line the worker says.</summary>
        public static async Task<Result> Run(Options options, Action<string> heard)
        {
            string name = "workspace-panel-" + Guid.NewGuid().ToString("N");
            using (NamedPipeServerStream pipe = Listen(name))
            {
                Process? process = Start(options.ForWorker(name));
                if (process == null) return new Result(Outcome.NoRights);
                using (process)
                {
                    Task connected = pipe.WaitForConnectionAsync();
                    while (!connected.IsCompleted)
                    {
                        if (process.HasExited) return new Result(Outcome.Failed);
                        await Task.WhenAny(connected, Task.Delay(200));
                    }
                    var result = new Result(Outcome.Failed);
                    using (var reader = new StreamReader(pipe, Encoding.UTF8))
                        for (string? line; (line = await reader.ReadLineAsync()) != null;)
                        {
                            string[] parts = line.Split(new[] { ' ' }, 3);
                            if (parts[0] == "ended") result = new Result((Outcome)Enum.Parse(typeof(Outcome), parts[1]), parts.Length > 2 ? parts[2] : "");
                            else heard(line);
                        }
                    return result;
                }
            }
        }

        /// <summary>Runs in the worker.</summary>
        public static int Serve(Options options)
        {
            using (var pipe = new NamedPipeClientStream(".", options.WorkFor!, PipeDirection.InOut))
            {
                pipe.Connect(10_000);
                var writer = new StreamWriter(pipe, new UTF8Encoding(false)) { AutoFlush = true };
                bool watched = true;
                void Say(string line)
                {
                    try
                    {
                        if (watched) writer.WriteLine(line);
                    }
                    catch (IOException)
                    {
                        watched = false;
                    }
                }
                Result result = Work.Run(options, new ProgressForWindow(Say, () => watched));
                Say("ended " + result.Outcome + " " + result.Detail);
                return result.ExitCode(options.Remove);
            }
        }

        /// <summary>For a silent call without the rights: Windows asks once, the exit code is the worker's.</summary>
        public static int RunElevated(string arguments)
        {
            using (Process? process = Start(arguments))
            {
                if (process == null) return new Result(Outcome.NoRights).ExitCode(false);
                process.WaitForExit();
                return process.ExitCode;
            }
        }

        private static Process? Start(string arguments)
        {
            try
            {
                return Process.Start(new ProcessStartInfo(LocalProgram(), arguments) { UseShellExecute = true, Verb = "runas", WorkingDirectory = Path.GetTempPath() });
            }
            catch (Win32Exception error)
            {
                Log.Write(error.NativeErrorCode == DeclinedByPerson ? "The question of Windows was declined" : error.Message);
                return null;
            }
        }

        /// <summary>An administrator does not see the network drives of the person, so a copy goes to this computer first.</summary>
        private static string LocalProgram()
        {
            string program = Assembly.GetExecutingAssembly().Location;
            string root = Path.GetPathRoot(program);
            if (!root.StartsWith(@"\\", StringComparison.Ordinal) && new DriveInfo(root).DriveType != DriveType.Network) return program;
            string copy = Path.Combine(Path.GetTempPath(), Path.GetFileName(program));
            File.Copy(program, copy, true);
            return copy;
        }

        private static NamedPipeServerStream Listen(string name)
        {
            var security = new PipeSecurity();
            using (WindowsIdentity me = WindowsIdentity.GetCurrent())
                security.AddAccessRule(new PipeAccessRule(me.User, PipeAccessRights.FullControl, AccessControlType.Allow));
            security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
            return new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 4096, 4096, security);
        }
    }
}
