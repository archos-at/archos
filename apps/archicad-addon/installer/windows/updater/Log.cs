using System;
using System.IO;
using System.Text;

namespace PanelSetup
{
    /// <summary>The updater's log in its folder, which every person may read; the one before it is kept beside it.</summary>
    internal static class Log
    {
        private const long Largest = 1_000_000;
        private static readonly object Gate = new object();
        private static string? file;

        public static void Open(string path)
        {
            file = path;
            try
            {
                if (File.Exists(path) && new FileInfo(path).Length > Largest) File.Copy(path, path + ".old", true);
                if (File.Exists(path) && new FileInfo(path).Length > Largest) File.Delete(path);
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                file = null;
            }
            Write(Facts.Title + " updater " + Facts.Version + Facts.Mark + ", " + Environment.OSVersion.VersionString);
        }

        public static void Write(string line)
        {
            if (file == null) return;
            lock (Gate)
            {
                try
                {
                    File.AppendAllText(file, DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss.fff'Z' ") + line + "\r\n", new UTF8Encoding(false));
                }
                catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
                {
                }
            }
        }
    }
}
