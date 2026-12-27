using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace PanelSetup
{
    /// <summary>Runs every check and fails the process on the first one that does not hold, naming it.</summary>
    internal static class Checks
    {
        private static readonly List<(string Name, Action Body)> All = new List<(string, Action)>();

        public static string Repository { get; private set; } = "";

        public static void Add(string name, Action body) => All.Add((name, body));

        public static int Main(string[] arguments)
        {
            Repository = arguments.Length > 0 ? Path.GetFullPath(arguments[0]) : FindRepository();
            ReleaseChecks.Register();
            OfferChecks.Register();
            PolicyChecks.Register();
            OutcomeChecks.Register();
            if (arguments.Length > 1) OfferChecks.RegisterMade(arguments[1]);
            int failed = 0;
            foreach ((string name, Action body) in All)
            {
                try
                {
                    body();
                    Console.WriteLine("ok   " + name);
                }
                catch (Exception error)
                {
                    failed++;
                    Console.WriteLine("FAIL " + name + ": " + error.Message);
                }
            }
            Console.WriteLine(All.Count - failed + " of " + All.Count + " hold");
            return failed == 0 ? 0 : 1;
        }

        public static void That(bool holds, string what)
        {
            if (!holds) throw new InvalidOperationException(what);
        }

        public static void Equal<T>(T expected, T actual, string what)
        {
            if (!EqualityComparer<T>.Default.Equals(expected, actual)) throw new InvalidOperationException(what + ": expected " + expected + ", got " + actual);
        }

        public static void Refused(Action action, string what)
        {
            try
            {
                action();
            }
            catch (Untrusted)
            {
                return;
            }
            throw new InvalidOperationException(what + " was not refused");
        }

        public static string TemporaryFolder()
        {
            string folder = Path.Combine(Path.GetTempPath(), "updater-checks-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            return folder;
        }

        private static string FindRepository()
        {
            foreach (string start in new[] { Environment.CurrentDirectory, AppContext.BaseDirectory })
                for (DirectoryInfo? folder = new DirectoryInfo(start); folder != null; folder = folder.Parent)
                    if (File.Exists(Path.Combine(folder.FullName, "contracts", "cad-machine-update.json"))) return folder.FullName;
            throw new DirectoryNotFoundException("the repository, as the first argument");
        }
    }
}
