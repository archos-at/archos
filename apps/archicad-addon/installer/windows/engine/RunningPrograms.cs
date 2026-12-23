using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace PanelSetup
{
    internal static class RunningPrograms
    {
        private const int QueryLimitedInformation = 0x1000;
        private const int Restore = 9;
        private const int LeavingTime = 10_000;

        public static IEnumerable<string> Paths() => All().Select(one => one.Value).ToArray();

        public static bool HasArchicadWindow() => All().Any(one => ArchicadSearch.IsArchicadProgram(one.Value) && one.Key.MainWindowHandle != IntPtr.Zero);

        /// <summary>The start page is a program of its own.</summary>
        public static bool IsArchicadInSight() => All().Any(one => ArchicadSearch.BelongsToArchicad(one.Value) && one.Key.MainWindowHandle != IntPtr.Zero);

        public static bool ShowArchicad()
        {
            foreach (Process process in All().Where(one => ArchicadSearch.IsArchicadProgram(one.Value)).Select(one => one.Key))
            {
                if (process.MainWindowHandle == IntPtr.Zero) continue;
                if (IsIconic(process.MainWindowHandle)) ShowWindow(process.MainWindowHandle, Restore);
                return SetForegroundWindow(process.MainWindowHandle);
            }
            return false;
        }

        /// <summary>The connector follows Archicad out within moments. It holds nobody's work, so one that hangs is ended.</summary>
        public static void LetConnectorLeave(string panel)
        {
            for (int waited = 0; waited < LeavingTime; waited += 200)
            {
                if (!In(panel).Any()) return;
                Thread.Sleep(200);
            }
            foreach (Process process in In(panel))
            {
                Log.Write("The connector did not end by itself: " + process.Id);
                try
                {
                    process.Kill();
                    process.WaitForExit(2000);
                }
                catch (Exception error) when (error is InvalidOperationException || error is System.ComponentModel.Win32Exception)
                {
                    Log.Write(error.Message);
                }
            }
        }

        private static IEnumerable<Process> In(string folder) =>
            All().Where(one => one.Value.StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase)).Select(one => one.Key).ToArray();

        private static IEnumerable<KeyValuePair<Process, string>> All()
        {
            foreach (Process process in Process.GetProcesses())
            {
                string? path = PathOf(process.Id);
                if (path != null) yield return new KeyValuePair<Process, string>(process, path);
            }
        }

        private static string? PathOf(int id)
        {
            IntPtr handle = OpenProcess(QueryLimitedInformation, false, id);
            if (handle == IntPtr.Zero) return null;
            try
            {
                var path = new StringBuilder(1024);
                int length = path.Capacity;
                return QueryFullProcessImageName(handle, 0, path, ref length) ? path.ToString() : null;
            }
            finally
            {
                CloseHandle(handle);
            }
        }

        [DllImport("kernel32.dll")]
        private static extern IntPtr OpenProcess(int access, bool inherit, int id);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int length);

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr handle);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsIconic(IntPtr window);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool ShowWindow(IntPtr window, int command);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetForegroundWindow(IntPtr window);
    }
}
