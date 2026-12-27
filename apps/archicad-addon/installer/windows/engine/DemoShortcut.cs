using System;
using System.IO;
using System.Reflection;

namespace PanelSetup
{
    /// <summary>While an Archicad loads the add-on in its demo mode only, the start menu opens it like that; Archicad itself has no such entry.</summary>
    internal static class DemoShortcut
    {
        public static void Renew(Archicad archicad)
        {
            Delete(archicad.Version);
            if (!Facts.OnlyInDemoMode) return;
            try
            {
                Write(archicad);
            }
            catch (Exception error)
            {
                Log.Write("No entry in the start menu: " + error.Message);
            }
        }

        public static void DeleteAll()
        {
            for (int version = Facts.FirstArchicad; version <= Facts.LastArchicad; version++) Delete(version);
        }

        public static void Delete(int version)
        {
            try
            {
                File.Delete(Place(version));
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                Log.Write(error.Message);
            }
        }

        public static string Name(int version) => Facts.Title + " " + version + " (Demo)";

        private static string Place(int version) =>
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), Name(version) + ".lnk");

        private static void Write(Archicad archicad)
        {
            object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            object link = Call(shell, "CreateShortcut", BindingFlags.InvokeMethod, Place(archicad.Version))!;
            Call(link, "TargetPath", BindingFlags.SetProperty, archicad.Program);
            Call(link, "Arguments", BindingFlags.SetProperty, "-DEMO");
            Call(link, "WorkingDirectory", BindingFlags.SetProperty, archicad.Folder);
            Call(link, "IconLocation", BindingFlags.SetProperty, UninstallEntry.Remover + ",0");
            Call(link, "Save", BindingFlags.InvokeMethod);
        }

        private static object? Call(object target, string member, BindingFlags kind, params object[] arguments) =>
            target.GetType().InvokeMember(member, kind, null, target, arguments);
    }
}
