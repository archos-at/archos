using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace PanelSetup
{
    /// <summary>How a run ended, sent by the installer itself (contracts/cad-install-outcome.json `report`): anonymous, only as far as the machine policy's Telemetry allows, and never in the way of the run.</summary>
    internal static class InstallReport
    {
        public const int Patience = 2_000;
        public const string Route = "/api/cad/installer/reports";
        private static readonly Regex Shape = new Regex(@"^[A-Za-z_][\w.]{0,79} at [A-Za-z_][\w.]{0,79}$");

        public static bool Allowed(string telemetry, Outcome outcome) => telemetry == "on" || (telemetry == "errors" && outcome != Outcome.Done);

        /// <summary>The kind of the innermost error and the installer's own step it came from, as "IOException at Disk.MoveFolder": never its message.</summary>
        public static string Reason(Exception error)
        {
            while (error.InnerException != null) error = error.InnerException;
            Type own = typeof(InstallReport);
            StackFrame? step = (new StackTrace(error).GetFrames() ?? Array.Empty<StackFrame>())
                .FirstOrDefault(frame => frame.GetMethod()?.DeclaringType?.Namespace == own.Namespace);
            return error.GetType().Name + " at " + (step == null ? "unknown" : StepOf(step));
        }

        public static string Text(string install, Result result, bool removing, bool quiet, IEnumerable<int> archicad, DateTime at)
        {
            string? reason = result.Outcome == Outcome.Failed && Shape.IsMatch(result.Detail) ? result.Detail : null;
            return "{\"schema\":1,\"install\":" + InstallRecord.Quoted(install) + ",\"version\":" + InstallRecord.Quoted(Facts.Version) +
                ",\"system\":\"windows\",\"action\":" + InstallRecord.Quoted(removing ? "remove" : "install") + ",\"part\":\"setup\"" +
                ",\"outcome\":" + InstallRecord.Quoted(InstallRecord.Code(result.Outcome)) + ",\"reason\":" + (reason == null ? "null" : InstallRecord.Quoted(reason)) +
                ",\"archicad\":[" + string.Join(",", archicad.Distinct().OrderBy(one => one)) + "]" +
                ",\"quiet\":" + (quiet ? "true" : "false") + ",\"at\":" + InstallRecord.Quoted(InstallRecord.Moment(at)) + "}";
        }

        /// <summary>The address the run was given, else the one the panel already uses, else the build's own.</summary>
        public static string Workspace(Options options, IEnumerable<Archicad> archicads) =>
            options.Workspace != null && Options.IsWorkspaceAddress(options.Workspace)
                ? options.Workspace
                : archicads.Select(one => OwnConnection.AddressIn(one.Panel)).FirstOrDefault(address => address != null) ?? Facts.DefaultWorkspace;

        /// <summary>In the background: the program may end once it is sent or Patience has passed, whichever comes first, and the run never learns whether it arrived.</summary>
        public static void Send(Result result, Options options, string? install, DateTime at)
        {
            if (install == null) return;
            string telemetry = MachinePolicy.Telemetry;
            if (!Allowed(telemetry, result.Outcome))
            {
                Log.Write("Not reported, as the office's IT set telemetry " + telemetry);
                return;
            }
            ArchicadSearch? search = ArchicadSearch.Last;
            IEnumerable<int> versions = search == null ? Enumerable.Empty<int>() : search.Supported.Select(one => one.Version).Concat(search.Unsupported);
            string body = Text(install, result, options.Remove, options.Quiet, versions, at);
            string workspace = Workspace(options, search?.Supported ?? Array.Empty<Archicad>());
            Log.Write("Reporting to " + workspace);
            var sender = new Thread(() => Post(workspace + Route, body)) { IsBackground = true };
            sender.Start();
            new Thread(() => sender.Join(Patience)) { IsBackground = false }.Start();
        }

        private static void Post(string address, string body)
        {
            try
            {
                // nosemgrep: csharp.lang.security.ssrf.web-request.ssrf
                var request = (HttpWebRequest)WebRequest.Create(address);
                request.Method = "POST";
                request.ContentType = "application/json";
                request.Timeout = Patience;
                request.ReadWriteTimeout = Patience;
                request.AllowAutoRedirect = false;
                byte[] bytes = Encoding.UTF8.GetBytes(body);
                request.ContentLength = bytes.Length;
                using (Stream stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                using (var answer = (HttpWebResponse)request.GetResponse()) Log.Write("Reported: " + (int)answer.StatusCode);
            }
            catch (Exception error)
            {
                Log.Write("Not reported: " + error.GetType().Name);
            }
        }

        private static string StepOf(StackFrame frame)
        {
            Type type = frame.GetMethod()!.DeclaringType!;
            while (type.DeclaringType != null && type.Name.StartsWith("<", StringComparison.Ordinal)) type = type.DeclaringType;
            Match method = Regex.Match(frame.GetMethod()!.Name, @"\w+");
            return type.Name + "." + (method.Success ? method.Value : "unknown");
        }
    }
}
