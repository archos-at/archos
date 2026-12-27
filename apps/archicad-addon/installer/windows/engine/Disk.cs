using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;

namespace PanelSetup
{
    /// <summary>File operations that outlast a virus scanner's short grip and say plainly why they failed.</summary>
    internal static class Disk
    {
        private const int Patience = 10_000;
        private const int DeleteAtRestart = 4;

        private static readonly int[] HeldByOthers = { 5, 32, 33, 1224 };
        private static readonly int[] Full = { 39, 112 };

        public static void Patiently(Action action)
        {
            for (int waited = 0; ; waited += 250)
            {
                try
                {
                    action();
                    return;
                }
                catch (Exception error) when (IsHeld(error))
                {
                    if (waited >= Patience)
                    {
                        Log.Write("Still held after " + Patience + " ms: " + error.Message);
                        throw new Stop(Outcome.FileLocked);
                    }
                    Thread.Sleep(250);
                }
                catch (IOException error) when (Full.Contains(Code(error)))
                {
                    Log.Write(error.Message);
                    throw new Stop(Outcome.DiskFull);
                }
            }
        }

        public static bool IsHeld(Exception error) =>
            error is UnauthorizedAccessException || (error is IOException && HeldByOthers.Contains(Code(error)));

        public static void MoveFolder(string from, string to) => Patiently(() =>
        {
            Directory.CreateDirectory(Path.GetDirectoryName(to));
            Directory.Move(from, to);
        });

        /// <summary>Puts a finished file in place in one step, so that a power cut leaves the old one or the new one.</summary>
        public static void PutInPlace(string finished, string target) => Patiently(() =>
        {
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            if (!string.Equals(Path.GetPathRoot(finished), Path.GetPathRoot(target), StringComparison.OrdinalIgnoreCase))
            {
                string beside = target + ".new";
                File.Copy(finished, beside, true);
                File.Delete(finished);
                finished = beside;
            }
            if (File.Exists(target))
            {
                File.SetAttributes(target, FileAttributes.Normal);
                if (!MoveFileEx(finished, target, 1 | 8)) throw new IOException(target, Marshal.GetHRForLastWin32Error());
            }
            else
            {
                File.Move(finished, target);
            }
        });

        public static void DeleteFolder(string folder)
        {
            if (!Directory.Exists(folder)) return;
            try
            {
                Patiently(() =>
                {
                    foreach (string file in Directory.GetFiles(folder, "*", SearchOption.AllDirectories)) File.SetAttributes(file, FileAttributes.Normal);
                    Directory.Delete(folder, true);
                });
            }
            catch (Stop)
            {
                foreach (string file in Directory.GetFiles(folder, "*", SearchOption.AllDirectories)) DeleteLater(file);
                foreach (string inner in Directory.GetDirectories(folder, "*", SearchOption.AllDirectories).OrderByDescending(one => one.Length)) DeleteLater(inner);
                DeleteLater(folder);
            }
        }

        /// <summary>A program that runs, such as the updater that started this setup, cannot be written over, but it can be moved out of the way.</summary>
        public static void SetAsideWhenRunning(string file)
        {
            try
            {
                new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.None).Dispose();
            }
            catch (IOException error) when (HeldByOthers.Contains(Code(error)))
            {
                string aside = file + "." + Guid.NewGuid().ToString("N") + ".old";
                File.Move(file, aside);
                DeleteLater(aside);
            }
        }

        public static void DeleteSetAside(string folder)
        {
            foreach (string old in Directory.GetFiles(folder, "*.old"))
            {
                try
                {
                    File.Delete(old);
                }
                catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
                {
                    Log.Write("Still running, so it goes at the next start of Windows: " + old);
                }
            }
        }

        public static void DeleteIfEmpty(string folder)
        {
            if (Directory.Exists(folder) && !Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder);
        }

        public static void DeleteLater(string path)
        {
            Log.Write("Goes away at the next start of Windows: " + path);
            MoveFileEx(path, null, DeleteAtRestart);
        }

        public static string Fingerprint(string file)
        {
            using (var algorithm = SHA256.Create())
            using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                return BitConverter.ToString(algorithm.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }

        public static IEnumerable<string> FoldersIn(string folder)
        {
            try
            {
                return new DirectoryInfo(folder).GetDirectories()
                    .Where(one => (one.Attributes & FileAttributes.ReparsePoint) == 0)
                    .Select(one => one.FullName).ToArray();
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException || error is ArgumentException)
            {
                return Array.Empty<string>();
            }
        }

        private static int Code(Exception error) => error.HResult & 0xFFFF;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool MoveFileEx(string from, string? to, int flags);
    }
}
