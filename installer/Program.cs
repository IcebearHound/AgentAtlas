using System;
using System.Diagnostics;
using System.Drawing;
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
                if (remove) {
                    // Windows locks the running image. Do not uninstall from that image.
                    string copy = Path.Combine(Path.GetTempPath(), "AgentAtlas-" + Guid.NewGuid().ToString("N") + ".exe");
                    File.Copy(App.Location, copy);
                    Process.Start(Hidden(copy, "--maintenance"));
                    return 0;
                }
                if (args.Length != 1 || args[0] != "--maintenance") return RunDesktop(url=>Process.Start(url));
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

        internal static string Address(Process server) {
            var ready = System.Threading.Tasks.Task.Run(delegate {
                string line;
                while ((line = server.StandardOutput.ReadLine()) != null) {
                    var url = Regex.Match(line, @"http://127\.0\.0\.1:\d+/");
                    if (url.Success) return url.Value;
                }
                return null;
            });
            if (!ready.Wait(15000) || ready.Result == null) throw new IOException("本地服务没有启动，请检查安装位置或重新安装。");
            return ready.Result;
        }

        static int RunDesktop(Action<string> browse) {
            bool first;
            using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, Tray, out first)) {
                if (!first) { show.Set(); return 0; }
                var start = Hidden(Path.Combine(Path.GetDirectoryName(App.Location), "node.exe"), "server.cjs");
                start.RedirectStandardOutput = true;
                using (var server = Process.Start(start))
                using (var menu = new Forms.ContextMenuStrip())
                using (var icon = Icon.ExtractAssociatedIcon(App.Location))
                using (var tray = new Forms.NotifyIcon { Icon = icon, ContextMenuStrip = menu })
                using (var timer = new Forms.Timer { Interval = 350 }) {
                    try {
                        var url = Address(server);
                        tray.Text = "AgentAtlas · " + url;
                        EventHandler open = delegate { browse(url); };
                        menu.Items.Add("打开 AgentAtlas", null, open);
                        menu.Items.Add("离线查看文件", null, delegate { Process.Start(Path.Combine(start.WorkingDirectory,"AgentAtlas.html")); });
                        menu.Items.Add("退出本地服务", null, delegate { Forms.Application.ExitThread(); });
                        tray.DoubleClick += open;
                        tray.Visible = true;
                        timer.Tick += delegate {
                            if (server.HasExited) Forms.Application.ExitThread();
                            else if (show.WaitOne(0)) open(null, EventArgs.Empty);
                        };
                        timer.Start();
                        open(null, EventArgs.Empty);
                        Forms.Application.Run();
                    } finally {
                        tray.Visible = false;
                        if (!server.HasExited) { server.Kill(); server.WaitForExit(5000); }
                    }
                }
                return 0;
            }
        }
    }
}
