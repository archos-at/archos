using System;
using System.IO;
using System.Security.AccessControl;
using System.Security.Principal;

namespace PanelSetup
{
    /// <summary>
    /// The computer's own folder beside the program: offers, which any person may add and only SYSTEM acts on, and the
    /// updater's folder, which only SYSTEM and the administrators write and everyone reads, with a download folder that
    /// nobody else reads either.
    /// </summary>
    internal static class MachinePlaces
    {
        private const FileSystemRights Reading = FileSystemRights.ReadAndExecute | FileSystemRights.Synchronize;
        private const InheritanceFlags Everything = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;

        public static string Offers => Environment.ExpandEnvironmentVariables(Contract.OffersFolder);
        public static string Updater => Environment.ExpandEnvironmentVariables(Contract.UpdaterFolder);
        public static string Root => Path.GetDirectoryName(Offers);
        public static string Downloads => Path.Combine(Updater, "Downloads");
        public static string Outcomes => Path.Combine(Updater, Contract.OutcomesFile);
        public static string LogFile => Path.Combine(Updater, "updater.log");
        public static string SetupLog => Path.Combine(Updater, "setup.log");

        private static SecurityIdentifier System => new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
        private static SecurityIdentifier Administrators => new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
        private static SecurityIdentifier Users => new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null);
        private static SecurityIdentifier CreatorOwner => new SecurityIdentifier(WellKnownSidType.CreatorOwnerSid, null);

        /// <summary>Makes each folder or puts its rules back, whoever made it first: one made before the installation by someone else becomes the computer's.</summary>
        public static void Secure()
        {
            Make(Root, Rules(new FileSystemAccessRule(Users, Reading, Everything, PropagationFlags.None, AccessControlType.Allow)));
            Make(Offers, Rules(
                new FileSystemAccessRule(Users, Reading | FileSystemRights.CreateFiles, InheritanceFlags.None, PropagationFlags.None, AccessControlType.Allow),
                new FileSystemAccessRule(CreatorOwner, FileSystemRights.Modify | FileSystemRights.Synchronize, InheritanceFlags.ObjectInherit, PropagationFlags.InheritOnly, AccessControlType.Allow)));
            Make(Updater, Rules(new FileSystemAccessRule(Users, Reading, Everything, PropagationFlags.None, AccessControlType.Allow)));
            Make(Downloads, Rules());
        }

        private static DirectorySecurity Rules(params FileSystemAccessRule[] more)
        {
            var security = new DirectorySecurity();
            security.SetOwner(Administrators);
            security.SetAccessRuleProtection(true, false);
            security.AddAccessRule(new FileSystemAccessRule(System, FileSystemRights.FullControl, Everything, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(Administrators, FileSystemRights.FullControl, Everything, PropagationFlags.None, AccessControlType.Allow));
            foreach (FileSystemAccessRule rule in more) security.AddAccessRule(rule);
            return security;
        }

        private static void Make(string folder, DirectorySecurity security)
        {
            if (Directory.Exists(folder) && (File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) Directory.Delete(folder);
            if (File.Exists(folder)) File.Delete(folder);
            Directory.CreateDirectory(folder, security);
            Directory.SetAccessControl(folder, security);
        }
    }
}
