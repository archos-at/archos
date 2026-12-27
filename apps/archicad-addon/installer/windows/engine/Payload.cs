using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;

namespace PanelSetup
{
    /// <summary>The files this program brings, read out of itself. The copy left behind for removal carries none.</summary>
    internal sealed class Payload : IDisposable
    {
        private const string Name = "payload.zip";
        private readonly ZipArchive archive;
        private readonly Action<long> written;

        public Payload(Action<long> written)
        {
            this.written = written;
            try
            {
                archive = new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream(Name), ZipArchiveMode.Read);
            }
            catch (InvalidDataException error)
            {
                throw Damaged(error);
            }
        }

        public static bool IsHere => Assembly.GetExecutingAssembly().GetManifestResourceNames().Contains(Name);

        public long SizeOf(string prefix) => Under(prefix).Sum(one => one.Length);

        public void Extract(string prefix, string folder)
        {
            foreach (ZipArchiveEntry entry in Under(prefix))
                Write(entry, Path.Combine(folder, entry.FullName.Substring(prefix.Length).TrimStart('/').Replace('/', '\\')));
        }

        public void ExtractFile(string name, string target) => Write(archive.GetEntry(name) ?? throw new FileNotFoundException(name), target);

        public void Dispose() => archive.Dispose();

        private IEnumerable<ZipArchiveEntry> Under(string prefix) =>
            archive.Entries.Where(one => one.FullName.StartsWith(prefix, StringComparison.Ordinal) && !one.FullName.EndsWith("/", StringComparison.Ordinal));

        private void Write(ZipArchiveEntry entry, string target)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            Disk.Patiently(() =>
            {
                using (Stream source = entry.Open())
                using (var file = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    var buffer = new byte[1 << 17];
                    long total = 0;
                    try
                    {
                        for (int count; (count = source.Read(buffer, 0, buffer.Length)) > 0; total += count)
                        {
                            file.Write(buffer, 0, count);
                            written(count);
                        }
                    }
                    catch (InvalidDataException error)
                    {
                        throw Damaged(error);
                    }
                    if (total != entry.Length) throw Damaged(new InvalidDataException(entry.FullName));
                    file.Flush(true);
                }
            });
        }

        private static Stop Damaged(Exception error)
        {
            Log.Write("This file is damaged: " + error.Message);
            return new Stop(Outcome.Damaged);
        }
    }
}
