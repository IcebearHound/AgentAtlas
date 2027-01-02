using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using Forms = System.Windows.Forms;

namespace Atlas {
    internal static class Program {
        internal static readonly Assembly App = typeof(Program).Assembly;
        internal static Stream Resource(string name) { return App.GetManifestResourceStream(name); }
        // The isolated WPF harness assigns a private event name in its own process.
        static string Tray = @"Local\IcebearHound.AgentAtlas.Desktop";

        [STAThread]
        public static int Main(string[] args) {
            // Same image, separate entry point. Never start the UI, Node, MCP
            // or a shell command from the administrator file transaction.
            if (args.Length > 0 && args[0] == "--desktop-files")
                return args.Length == 2 ? Installation.FileWorker(args[1]) : 2;
            try {
                bool remove = args.Length == 1 && args[0] == "--uninstall";
#if !SETUP
                if (remove || args.Length == 0) {
                    // Windows locks the running image. Do not uninstall from that image.
                    string copy = Path.Combine(Path.GetTempPath(), "AgentAtlas-" + Guid.NewGuid().ToString("N") + ".exe");
                    File.Copy(App.Location, copy);
                    Process.Start(Hidden(copy, "--maintenance"));
                    return 0;
                }
                if (args.Length != 1 || args[0] != "--maintenance") return 2;
                remove = true;
                CleanCopy();
#endif
                bool first;
                using (var single = new Mutex(true, Tray + ".Setup", out first)) {
                    if (!first) throw new IOException("请切换到已经打开的安装程序。");
                    var application = new System.Windows.Application();
                    return application.Run(new SetupWindow(new Installation(), remove));
                }
            } catch (Exception ex) {
                Forms.MessageBox.Show(ex.Message, "AgentAtlas", Forms.MessageBoxButtons.OK, Forms.MessageBoxIcon.Error);
                return 1;
            }
        }

        static void CleanCopy() {
            string path = App.Location;
            if (!string.Equals(Path.GetDirectoryName(path), Path.GetTempPath().TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)
                || !Regex.IsMatch(Path.GetFileName(path), @"^AgentAtlas-[0-9a-f]{32}\.exe$")) return;
            // Pass only the exact temporary filename through the environment, never as shell code.
            var start = Hidden(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
                "-NoProfile -NonInteractive -Command \"Wait-Process -Id $env:ATLAS_PID -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $env:ATLAS_COPY -Force\"");
            start.EnvironmentVariables["ATLAS_PID"] = Process.GetCurrentProcess().Id.ToString();
            start.EnvironmentVariables["ATLAS_COPY"] = path;
            Process.Start(start);
        }

        internal static ProcessStartInfo Hidden(string file, string args) {
            return new ProcessStartInfo(file, args) {
                CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(file)
            };
        }

        internal static void CheckStopped() {
            EventWaitHandle running;
            if (EventWaitHandle.TryOpenExisting(Tray, out running)) {
                running.Dispose();
                throw new IOException("请先从任务栏托盘退出 AgentAtlas，再重试。");
            }
        }

        // Probe the installed renderer, preload and worker in an empty profile.
        // A ready signal is only emitted after catalog IPC and React's first mount.
        internal static void CheckDesktop(string dir) {
            string temp = Path.Combine(Path.GetTempPath(), "atlas-check-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temp);
            try {
                var check = Hidden(Path.Combine(dir,"AgentAtlas.exe"), "--atlas-check --user-data-dir=\"" + temp + "\"");
                check.EnvironmentVariables["CODEX_HOME"] = Path.Combine(temp,"empty");
                check.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
                using (var app = Process.Start(check)) {
                    if (!app.WaitForExit(30000)) {
                        app.Kill();
                        app.WaitForExit(5000);
                        throw new IOException("桌面应用启动超时，已停止安装。");
                    }
                    // Zero can also mean a secondary instance exited without loading the app.
                    if (app.ExitCode != 81) throw new IOException("桌面应用启动失败，请检查安装包与系统环境。");
                }
            } finally {
                try { Directory.Delete(temp,true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
        }
    }
}
