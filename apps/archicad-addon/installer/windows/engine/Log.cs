using System;
using System.IO;
using System.Text;

namespace PanelSetup
{
    internal static class Log
    {
        private static readonly object Gate = new object();
        private static string? file;

        public static void Open(string? wanted, bool removing)
        {
            string name = removing ? "workspace-panel-removal.log" : "workspace-panel-setup.log";
            file = wanted ?? Path.Combine(Path.GetTempPath(), name);
            try
            {
                File.WriteAllText(file, "", new UTF8Encoding(false));
            }
            catch (Exception)
            {
                file = null;
            }
            Write(Facts.Title + " " + Facts.Version + Facts.Mark + ", " + Environment.OSVersion.VersionString);
        }

        public static void Write(string line)
        {
            if (file == null) return;
            lock (Gate)
            {
                try
                {
                    File.AppendAllText(file, DateTime.Now.ToString("HH:mm:ss.fff ") + line + "\r\n", new UTF8Encoding(false));
                }
                catch (IOException)
                {
                }
            }
        }
    }
}
