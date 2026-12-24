using System;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace PanelSetup
{
    /// <summary>How the last run ended, for the connector to tell its office once (contracts/cad-install-outcome.json): codes and versions, never a name or a path.</summary>
    internal static class InstallRecord
    {
        public static string Place => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "WorkspacePanel", "install-outcome.json");

        /// <summary>Runs that changed nothing and leave the record of the run before them as it was.</summary>
        private static readonly Outcome[] NotRecorded = { Outcome.AlreadyRunning, Outcome.NothingToUpdate, Outcome.UpToDate };

        public static string Code(Outcome outcome) => Regex.Replace(outcome.ToString(), "(?<=.)([A-Z])", "_$1").ToLowerInvariant();

        public static string Text(Outcome outcome, bool removing, bool quiet, string? installed, DateTime at) =>
            "{\"schema\":1,\"version\":" + Quoted(Facts.Version) + ",\"action\":" + Quoted(removing ? "remove" : "install") +
            ",\"outcome\":" + Quoted(Code(outcome)) + ",\"installed\":" + (installed == null ? "null" : Quoted(installed)) +
            ",\"quiet\":" + (quiet ? "true" : "false") +
            ",\"at\":" + Quoted(at.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture)) + "}";

        public static void Write(Result result, Options options)
        {
            if (Array.IndexOf(NotRecorded, result.Outcome) >= 0) return;
            try
            {
                if (options.Remove && result.Outcome == Outcome.Done)
                {
                    Forget();
                    return;
                }
                string text = Text(result.Outcome, options.Remove, options.Quiet, UninstallEntry.InstalledVersion, DateTime.UtcNow);
                Directory.CreateDirectory(Path.GetDirectoryName(Place)!);
                string draft = Place + ".new";
                File.WriteAllText(draft, text, new UTF8Encoding(false));
                if (File.Exists(Place)) File.Replace(draft, Place, null);
                else File.Move(draft, Place);
            }
            catch (Exception error)
            {
                Log.Write("The record of this run was not written: " + error.GetType().Name);
            }
        }

        private static void Forget()
        {
            string folder = Path.GetDirectoryName(Place)!;
            if (File.Exists(Place)) File.Delete(Place);
            if (Directory.Exists(folder) && Directory.GetFileSystemEntries(folder).Length == 0) Directory.Delete(folder);
        }

        private static string Quoted(string text) => "\"" + text.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }
}
