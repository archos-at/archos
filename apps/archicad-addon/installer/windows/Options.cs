using System;
using System.Collections.Generic;
using System.Linq;

namespace PanelSetup
{
    /// <summary>What was given on the command line. The switches of Inno Setup keep their names, because offices already deploy with them.</summary>
    internal sealed class Options
    {
        public bool Quiet { get; private set; }
        public bool Remove { get; private set; }
        public bool RenewTapir { get; private set; }

        /// <summary>Installs only over an earlier version, as the computer's updater does: every address and everything of a person stays.</summary>
        public bool Update { get; private set; }
        public string? Workspace { get; private set; }
        public string? LogFile { get; private set; }
        public string? WorkFor { get; private set; }
        public IReadOnlyList<string> Unknown { get; private set; } = Array.Empty<string>();

        private static readonly string[] Ignored = { "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-", "/NOCANCEL", "/CLOSEAPPLICATIONS", "/NOCLOSEAPPLICATIONS" };

        public static Options Read(IEnumerable<string> arguments)
        {
            var options = new Options { Remove = !Payload.IsHere };
            var unknown = new List<string>();
            foreach (string argument in arguments)
            {
                string[] parts = argument.Split(new[] { '=' }, 2);
                string value = parts.Length > 1 ? parts[1].Trim('"') : "";
                switch (parts[0].ToUpperInvariant())
                {
                    case "/SILENT":
                    case "/VERYSILENT": options.Quiet = true; break;
                    case "/REMOVE": options.Remove = true; break;
                    case "/RENEWTAPIR": options.RenewTapir = true; break;
                    case "/UPDATE": options.Update = true; break;
                    case "/WORKSPACE": options.Workspace = Address(value); break;
                    case "/LOG": options.LogFile = value.Length > 0 ? value : null; break;
                    case "/WORK": options.WorkFor = value; break;
                    case string known when Ignored.Contains(known): break;
                    default: unknown.Add(argument); break;
                }
            }
            options.Unknown = unknown;
            return options;
        }

        public static bool IsWorkspaceAddress(string address)
        {
            const string scheme = "https://";
            return address.StartsWith(scheme, StringComparison.Ordinal) && address.Length > scheme.Length &&
                address.Substring(scheme.Length).All(one => (one >= 'a' && one <= 'z') || (one >= '0' && one <= '9') || one == '.' || one == '-' || one == ':');
        }

        /// <summary>The command line that hands this work to a second process of the same program.</summary>
        public string ForWorker(string pipe)
        {
            var arguments = new List<string> { "/WORK=" + pipe };
            if (Quiet) arguments.Add("/VERYSILENT");
            if (Remove) arguments.Add("/REMOVE");
            if (RenewTapir) arguments.Add("/RENEWTAPIR");
            if (Update) arguments.Add("/UPDATE");
            if (Workspace != null) arguments.Add("\"/WORKSPACE=" + Workspace.Replace("\"", "") + "\"");
            if (LogFile != null) arguments.Add("\"/LOG=" + LogFile + "\"");
            return string.Join(" ", arguments);
        }

        public Options WithTapirRenewed()
        {
            var options = (Options)MemberwiseClone();
            options.RenewTapir = true;
            return options;
        }

        private static string? Address(string given)
        {
            string address = given.Trim().ToLowerInvariant();
            if (address.EndsWith("/", StringComparison.Ordinal)) address = address.Substring(0, address.Length - 1);
            return address.Length > 0 ? address : null;
        }
    }
}
