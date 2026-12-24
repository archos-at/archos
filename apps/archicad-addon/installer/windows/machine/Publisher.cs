using System;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>
    /// Who signed a program, as Windows checks it. An installation by a signed installer remembers its publisher, and
    /// from then on the updater takes only installers that Windows trusts and that carry the same publisher.
    /// </summary>
    internal static class Publisher
    {
        private const string Own = @"SOFTWARE\WorkspacePanel";
        private const string Value = "Publisher";
        private const int Revoked = unchecked((int)0x800B010C);
        private const int NoUserInterface = 2;
        private const int RevokeNone = 0;
        private const int RevokeWholeChain = 1;
        private const int ChoiceFile = 1;
        private const int ExcludeRoot = 0x80;
        private static readonly Guid VerifyFile = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");

        /// <summary>The subject of the certificate a file is signed with and that Windows trusts; null when it is not, or not validly, signed.</summary>
        public static string? Of(string file)
        {
            string? subject = Subject(file);
            if (subject == null) return null;
            int trusted = Check(file, RevokeNone);
            if (trusted != 0)
            {
                Log.Write("Windows does not trust the signature of " + file + ": 0x" + trusted.ToString("X8"));
                return null;
            }
            int revocation = Check(file, RevokeWholeChain);
            if (revocation == Revoked) return null;
            if (revocation != 0) Log.Write("Whether the certificate was revoked could not be checked: 0x" + revocation.ToString("X8"));
            return subject;
        }

        public static string? Remembered
        {
            get
            {
                using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (RegistryKey? own = machine.OpenSubKey(Own)) return own?.GetValue(Value) as string;
            }
        }

        /// <summary>After an installation by <paramref name="installer"/>: its publisher from now on, or none when it was not signed.</summary>
        public static void Remember(string installer)
        {
            string? subject = Of(installer);
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
            using (RegistryKey own = machine.CreateSubKey(Own))
            {
                if (subject != null) own.SetValue(Value, subject);
                else own.DeleteValue(Value, false);
            }
            Log.Write("Signed by: " + (subject ?? "nobody Windows trusts"));
        }

        public static void Forget()
        {
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                machine.DeleteSubKeyTree(Own, false);
        }

        private static string? Subject(string file)
        {
            try
            {
                using (var certificate = new X509Certificate2(X509Certificate.CreateFromSignedFile(file))) return certificate.Subject;
            }
            catch (CryptographicException)
            {
                return null;
            }
        }

        private static int Check(string file, int revocation)
        {
            var info = new FileInfo { Path = file };
            IntPtr pointer = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(FileInfo)));
            try
            {
                Marshal.StructureToPtr(info, pointer, false);
                var data = new TrustData { RevocationChecks = revocation, File = pointer, ProviderFlags = revocation == RevokeNone ? 0 : ExcludeRoot };
                return WinVerifyTrust(new IntPtr(-1), VerifyFile, data);
            }
            finally
            {
                Marshal.DestroyStructure(pointer, typeof(FileInfo));
                Marshal.FreeHGlobal(pointer);
            }
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private sealed class FileInfo
        {
            public int Size = Marshal.SizeOf(typeof(FileInfo));
            public string Path = "";
            public IntPtr Handle = IntPtr.Zero;
            public IntPtr KnownSubject = IntPtr.Zero;
        }

        [StructLayout(LayoutKind.Sequential)]
        private sealed class TrustData
        {
            public int Size = Marshal.SizeOf(typeof(TrustData));
            public IntPtr PolicyCallbackData = IntPtr.Zero;
            public IntPtr ClientData = IntPtr.Zero;
            public int UserInterface = NoUserInterface;
            public int RevocationChecks;
            public int UnionChoice = ChoiceFile;
            public IntPtr File;
            public int StateAction;
            public IntPtr StateData = IntPtr.Zero;
            public IntPtr UrlReference = IntPtr.Zero;
            public int ProviderFlags;
            public int UserInterfaceContext;
            public IntPtr SignatureSettings = IntPtr.Zero;
        }

        [DllImport("wintrust.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
        private static extern int WinVerifyTrust(IntPtr window, [MarshalAs(UnmanagedType.LPStruct)] Guid action, TrustData data);
    }
}
