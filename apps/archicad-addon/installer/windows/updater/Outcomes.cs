using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using System.Text;

namespace PanelSetup
{
    /// <summary>One line of the outcome file: exactly an entry of the sync request's updates, so a connector passes it on as it is.</summary>
    [DataContract]
    internal sealed class OutcomeLine
    {
        [DataMember(Name = "version", Order = 0)] public string Version { get; set; } = "";
        [DataMember(Name = "part", Order = 1)] public string Part { get; set; } = "installer";
        [DataMember(Name = "outcome", Order = 2)] public string Outcome { get; set; } = "";
        [DataMember(Name = "reason", Order = 3)] public string? Reason { get; set; }
        [DataMember(Name = "at", Order = 4)] public string At { get; set; } = "";

        public DateTime When => DateTime.Parse(At, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);

        public bool Failed => Outcome == "failed" || Outcome == "rolled_back";
    }

    /// <summary>What became of each release on this computer, oldest first; also what keeps a failing release from being tried every hour.</summary>
    internal sealed class OutcomeBook
    {
        private static readonly TimeSpan LongestPause = TimeSpan.FromHours(24);
        private readonly string file;

        private OutcomeBook(string file, List<OutcomeLine> lines)
        {
            this.file = file;
            Lines = lines;
        }

        public List<OutcomeLine> Lines { get; }

        public static OutcomeBook Open(string file)
        {
            var lines = new List<OutcomeLine>();
            if (File.Exists(file))
                foreach (string line in File.ReadAllLines(file, Encoding.UTF8).Where(one => one.Trim().Length > 0))
                {
                    try
                    {
                        OutcomeLine? read = Json.Read<OutcomeLine>(Encoding.UTF8.GetBytes(line));
                        if (read != null && DottedVersion.Parse(read.Version) != null) lines.Add(read);
                    }
                    catch (Untrusted)
                    {
                    }
                }
            return new OutcomeBook(file, lines);
        }

        public void Add(DottedVersion version, string outcome, string? reason, DateTime now)
        {
            Log.Write("Outcome for " + version + ": " + outcome + (reason != null ? " (" + reason + ")" : ""));
            Lines.Add(new OutcomeLine { Version = version.Text, Outcome = outcome, Reason = reason, At = now.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture) });
            if (Lines.Count > Contract.OutcomesKept) Lines.RemoveRange(0, Lines.Count - Contract.OutcomesKept);
            string written = file + ".new";
            File.WriteAllText(written, string.Concat(Lines.Select(one => Encoding.UTF8.GetString(Json.Write(one)) + "\n")), new UTF8Encoding(false));
            if (File.Exists(file)) File.Replace(written, file, null);
            else File.Move(written, file);
        }

        public bool LastIs(DottedVersion version, string outcome)
        {
            OutcomeLine? last = Lines.LastOrDefault(one => one.Version == version.Text);
            return last != null && last.Outcome == outcome;
        }

        /// <summary>After a failure the next try waits an hour, after each further one twice as long, never more than a day.</summary>
        public DateTime NextTry(DottedVersion version)
        {
            OutcomeLine[] failures = Lines.Where(one => one.Version == version.Text).Reverse().TakeWhile(one => one.Outcome != "installed").Where(one => one.Failed).ToArray();
            if (failures.Length == 0) return DateTime.MinValue;
            TimeSpan pause = TimeSpan.FromHours(Math.Pow(2, Math.Min(failures.Length - 1, 10)));
            return failures[0].When + (pause < LongestPause ? pause : LongestPause);
        }

        /// <summary>A run that started an installer and never told how it ended was cut off, by a power cut or a restart.</summary>
        public void SettleInterrupted(DateTime now)
        {
            OutcomeLine? last = Lines.LastOrDefault();
            if (last != null && last.Outcome == "started") Add(DottedVersion.Parse(last.Version)!, "failed", "interrupted", now);
        }
    }
}
