using System;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace PanelSetup
{
    /// <summary>How the last run ended, for the connector to tell its office once (contracts/cad-install-outcome.json): codes, versions and a random id of the installation, never a name or a path.</summary>
    internal static class InstallRecord
    {
        private static readonly Regex KeptInstall = new Regex("\"install\"\\s*:\\s*\"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\"");

        public static string Place => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "WorkspacePanel", "install-outcome.json");

        /// <summary>Runs that changed nothing and leave the record of the run before them as it was.</summary>
        private static readonly Outcome[] NotRecorded = { Outcome.AlreadyRunning, Outcome.NothingToUpdate, Outcome.UpToDate };

        public static string Code(Outcome outcome) => Regex.Replace(outcome.ToString(), "(?<=.)([A-Z])", "_$1").ToLowerInvariant();

        public static string Moment(DateTime at) => at.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

        public static string Text(Outcome outcome, bool removing, bool quiet, string? installed, DateTime at, string install) =>
            "{\"schema\":1,\"version\":" + Quoted(Facts.Version) + ",\"action\":" + Quoted(removing ? "remove" : "install") +
            ",\"outcome\":" + Quoted(Code(outcome)) + ",\"installed\":" + (installed == null ? "null" : Quoted(installed)) +
            ",\"quiet\":" + (quiet ? "true" : "false") +
            ",\"at\":" + Quoted(Moment(at)) + ",\"install\":" + Quoted(install) + "}";

        /// <summary>The id of the installation this run belongs to; none for a run that leaves the record as it was.</summary>
        public static string? Write(Result result, Options options, DateTime at, string? kept)
        {
            if (Array.IndexOf(NotRecorded, result.Outcome) >= 0) return null;
            string install = kept ?? Guid.NewGuid().ToString();
            try
            {
                if (options.Remove && result.Outcome == Outcome.Done)
                {
                    Forget();
                    return install;
                }
                string text = Text(result.Outcome, options.Remove, options.Quiet, UninstallEntry.InstalledVersion, at, install);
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
            return install;
        }

        /// <summary>Read before the run: a removal takes the record away.</summary>
        public static string? KeptId()
        {
            try
            {
                Match kept = File.Exists(Place) ? KeptInstall.Match(File.ReadAllText(Place)) : Match.Empty;
                return kept.Success ? kept.Groups[1].Value : null;
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                return null;
            }
        }

        private static void Forget()
        {
            string folder = Path.GetDirectoryName(Place)!;
            if (File.Exists(Place)) File.Delete(Place);
            if (Directory.Exists(folder) && Directory.GetFileSystemEntries(folder).Length == 0) Directory.Delete(folder);
        }

        public static string Quoted(string text) => "\"" + text.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }
}
