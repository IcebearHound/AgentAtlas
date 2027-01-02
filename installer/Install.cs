using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace Atlas {
    // Back up only the individual files we own, on their original volumes.
    // No recursive deletes, even on rollback or when relocating an install.
    internal sealed class Changes : IDisposable {
        readonly Stack<Action> undo = new Stack<Action>();
        readonly List<string> trash = new List<string>();
        readonly List<string> directories = new List<string>();
        readonly List<Action> finish = new List<Action>();
        public void OnError(Action rollback) { undo.Push(rollback); }
        public void Include(Action commit, Action rollback) {
            finish.Add(commit);
            OnError(rollback);
        }
        public void Folder(string dir) {
            if (Directory.Exists(dir)) return;
            Directory.CreateDirectory(dir);
            directories.Add(dir);
        }
        public void Retire(string path, bool shortcut = false) {
            if (!shortcut) Installation.Plain(path);
            if (!File.Exists(path)) return;
            if ((File.GetAttributes(path) & FileAttributes.ReadOnly) != 0)
                throw new IOException("请先取消文件的只读属性：" + path);
            string saved = Path.Combine(Path.GetDirectoryName(path), ".atlas-" + Guid.NewGuid().ToString("N") + ".bak");
            File.Move(path, saved);
            trash.Add(saved);
            OnError(delegate { File.Move(saved, path); });
        }
        // Electron subprocesses and the registration worker may briefly hold
        // their image files after the main process reports that it exited.
        internal static void AfterUnlock(string path, Action<string> action) {
            for (int delay = 40; ; delay *= 2) {
                Installation.Plain(path);
                try { action(path); return; }
                catch (IOException error) {
                    int code = error.HResult & 65535;
                    if ((code != 32 && code != 33) || delay > 640) throw;
                    System.Threading.Thread.Sleep(delay);
                }
            }
        }
        public void Put(string path, Stream data, Action<int> count) {
            Installation.Plain(path);
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                OnError(delegate { AfterUnlock(path,File.Delete); });
                byte[] bytes = new byte[131072];
                int size;
                while ((size = data.Read(bytes,0,bytes.Length)) > 0) {
                    output.Write(bytes,0,size);
                    count(size);
                }
            }
        }
        public void Commit() {
            // Confirm the protected side before discarding any ordinary backups.
            foreach (var complete in finish.AsEnumerable().Reverse()) complete();
            undo.Clear();
            foreach (string bak in trash) {
                try { File.Delete(bak); }
                catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
        }
        public void Dispose() {
            var failed = new List<Exception>();
            while (undo.Count > 0) {
                try { undo.Pop()(); } catch (Exception ex) { failed.Add(ex); }
            }
            foreach (var path in directories.AsEnumerable().Reverse()) Installation.TryEmpty(path);
            if (failed.Count != 0) throw new IOException("无法完全回退，请保留 .bak 备份并检查：" + failed[0].Message);
        }
    }

    internal sealed partial class Installation {
        const string RegistryPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\IcebearHound.AgentAtlas";
        const string Marker = ".agentatlas-desktop";
        const string PanelFile = "agentatlas-mcp.cjs";
        const string Exe = "AgentAtlas.exe";
        const string Node = "node.exe";
        const string Terms = "NODE-LICENSE.txt";
        const string Maintenance = "AgentAtlas-Maintenance.exe";
        static readonly string[] Files = Build.Desktop;
        static readonly string[] Legacy = { Exe, Node, Terms, "server.cjs", "AgentAtlas.html", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt" };
        static readonly string[] Subdirs = { "locales", "resources" };
        static bool BrowserHost(string version) { return new System.Version(version) < new System.Version(0,2,0); }
        static string[] Owned(string version) { return BrowserHost(version) ? Legacy : Files; }
        string Disabled { get { return At(Panel,".desktop-disabled"); } }
        internal bool PluginOnly { get { return File.Exists(Disabled); } }
        readonly string key, desktop, startMenu, token;
        internal readonly string Default, Personal, Home, Panel, Runtime, Preference, Current, Version;
        internal static bool Same(string a, string b) { return string.Equals(a,b,StringComparison.OrdinalIgnoreCase); }
        internal static string At(string path, string leaf) { return Path.Combine(path,leaf); }
        internal bool Installed { get { return !string.IsNullOrEmpty(Current); } }
        internal bool Shortcut { get { return !Installed || File.Exists(desktop); } }
        internal bool Managed { get { return File.Exists(At(Runtime,Marker)); } }
        internal bool Independent { get { return !Managed && File.Exists(At(Panel,PanelFile)); } }
        internal bool HasPreference { get { return !Independent && File.Exists(Preference) && new FileInfo(Preference).Length == 0; } }
        internal bool CanRemove { get { return Installed || Managed || HasPreference; } }
        internal string PanelMessage { get; private set; }

        static string Special(Environment.SpecialFolder id) { return Environment.GetFolderPath(id); }
        // Pick a volume, not a permission level. The product directory may not exist yet.
        internal static string PreferredDrive() {
            var drive = new DriveInfo(@"D:\");
            return drive.DriveType == DriveType.Fixed && drive.IsReady ? drive.Name : null;
        }
        internal Installation() : this(RegistryPath, Special(Environment.SpecialFolder.DesktopDirectory),
            Special(Environment.SpecialFolder.Programs), At(Special(Environment.SpecialFolder.LocalApplicationData), "Programs"),
            PreferredDrive()) {}

        internal Installation(string subkey, string desk, string programs, string apps, string preferredDrive = null) {
            key = subkey;
            desktop = At(desk,"AgentAtlas.lnk");
            startMenu = At(programs,"AgentAtlas.lnk");
            Personal = At(apps,"AgentAtlas");
            Default = preferredDrive == null ? Personal : At(At(preferredDrive,"Program Files"),"AgentAtlas");
            Home = Path.GetFullPath(Environment.GetEnvironmentVariable("CODEX_HOME") ?? At(Special(Environment.SpecialFolder.UserProfile),".codex"));
            Panel = At(Home,"agentatlas");
            Runtime = At(Panel,"desktop-runtime");
            Preference = At(Panel,".updates-disabled");
            using (var record = Registry.CurrentUser.OpenSubKey(key)) {
                if (record == null) return;
                Current = record.GetValue("InstallLocation") as string;
                token = record.GetValue("AtlasId") as string;
                Version = record.GetValue("DisplayVersion") as string;
                Guid parsed;
                if (!Installed || !Guid.TryParseExact(token,"N",out parsed) || Version == null)
                    throw new IOException("安装记录不完整，请检查 Windows 的已安装应用。");
            }
        }

        internal static void Plain(string path) {
            for (string cursor = path; cursor != null; cursor = Path.GetDirectoryName(cursor)) {
                try {
                    if ((File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0)
                        throw new IOException("请用实际目录，不要使用符号链接或目录联接。");
                } catch (FileNotFoundException) {} catch (DirectoryNotFoundException) {}
                if (cursor == Path.GetPathRoot(cursor)) break;
            }
        }

        internal static void TryEmpty(string dir) {
            try { Directory.Delete(dir, false); }
            catch (IOException) {} catch (UnauthorizedAccessException) {}
        }

        internal static string Units(long bytes) {
            if (bytes >= 1073741824) return (bytes/1073741824.0).ToString("0.00") + " GB";
            if (bytes < 1024) return bytes + " B";
            return (bytes/1048576.0).ToString("0.0") + " MB";
        }

        internal static string Folder(string path) {
            string dir = path.Trim().TrimEnd('\\');
            if (dir.Length < 4 || dir.Length > 190 || dir[1] != ':' || dir[2] != '\\' || !char.IsLetter(dir[0]) ||
                dir.Substring(3).Split('\\').Any(n => n.Length == 0 || n.TrimEnd(' ','.') != n || n.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                    System.Text.RegularExpressions.Regex.IsMatch(n, @"(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)")))
                throw new IOException(@"请输入完整路径，例如 D:\Program Files\AgentAtlas。");
            dir = Path.GetFullPath(dir);
            if (new DriveInfo(dir.Substring(0,1)).DriveType != DriveType.Fixed) throw new IOException("请选择本机固定磁盘。");
            Plain(dir);
            for (string cursor = dir; cursor != null; cursor = Path.GetDirectoryName(cursor))
                if (File.Exists(cursor)) throw new IOException("安装位置不能是文件。");
            return dir;
        }

        static void NotNewer(string path, string marker) {
            if (!File.Exists(path)) return;
            Plain(path);
            using (var reader = File.OpenText(path)) {
                string line = reader.ReadLine() ?? "";
                System.Version v;
                if (!line.StartsWith(marker) || !System.Version.TryParse(line.Substring(marker.Length),out v))
                    throw new IOException("文件标识异常，已保留原文件：" + Path.GetFileName(path));
                if (v > new System.Version(Build.Version)) throw new IOException("已安装更高版本，请下载最新的安装包。");
            }
        }

        bool NeedsRuntime {
            get {
                string node = At(Runtime,Node);
                if (!Managed || !File.Exists(node) || !File.Exists(At(Runtime,Terms))) return true;
                var info = FileVersionInfo.GetVersionInfo(node);
                return info.FileMajorPart+"."+info.FileMinorPart+"."+info.FileBuildPart != Build.NodeVersion;
            }
        }
        long Extra {
            get {
                using (var data = Program.Resource("payload"))
                using (var zip = new ZipArchive(data,ZipArchiveMode.Read))
                    return zip.GetEntry(PanelFile).Length + (NeedsRuntime ? zip.GetEntry(Node).Length + zip.GetEntry(Terms).Length : 0);
            }
        }
        internal string ValidatePlugin() {
            if (Independent) throw new IOException("已有独立安装的 Codex 面板，不会覆盖。");
            CheckPanel();
            NotNewer(At(Panel,PanelFile),"// AgentAtlas Codex panel v");
            var drive = new DriveInfo(Path.GetPathRoot(Home));
            long extra = Extra;
            if (drive.AvailableFreeSpace < extra) throw new IOException("Codex 所在磁盘的空间不足。");
            return "插件需要 " + Units(extra) + "     ·     " + drive.Name[0] + " 盘可用 " + Units(drive.AvailableFreeSpace);
        }
        internal string Validate(string path, bool panel) {
            string dir = Folder(path);
            if (Same(dir,Home) || dir.StartsWith(Home+"\\",StringComparison.OrdinalIgnoreCase))
                throw new IOException("请将桌面程序安装在 Codex 数据目录之外。");
            if (!Same(dir,Current) && Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any())
                throw new IOException("请选择空文件夹，避免覆盖已有文件。");
            if (Installed) {
                if (new System.Version(Version) > new System.Version(Build.Version)) throw new IOException("已安装更高版本。");
                if (BrowserHost(Version)) NotNewer(At(Current,"server.cjs"),"// AgentAtlas Portable v");
            }
            var drive = new DriveInfo(Path.GetPathRoot(dir));
            long free = drive.AvailableFreeSpace;
            if (panel) CheckPanel();
            long extra = panel ? Extra : 0;
            bool shared = Same(Path.GetPathRoot(dir),Path.GetPathRoot(Home));
            if (free < Build.Size + (shared ? extra : 0))
                throw new IOException("所选磁盘空间不足，请更换安装位置。");
            if (panel) {
                if (Independent) throw new IOException("已有独立安装的 Codex 面板，不会覆盖。");
                if (new DriveInfo(Path.GetPathRoot(Home)).AvailableFreeSpace < extra)
                    throw new IOException("Codex 所在磁盘的空间不足。");
                NotNewer(At(Panel,PanelFile),"// AgentAtlas Codex panel v");
                if (!shared) return drive.Name[0] + " 盘需要 " + Units(Build.Size) + "，可用 " + Units(free)
                    + "    ·    面板另需 " + Home[0] + " 盘 " + Units(extra);
            }
            return "需要 " + Units(Build.Size+extra) + "     ·     " + drive.Name[0] + " 盘可用 " + Units(free);
        }

        void VerifyRecord() {
            var latest = new Installation(key,Path.GetDirectoryName(desktop),Path.GetDirectoryName(startMenu),Path.GetDirectoryName(Personal));
            if (latest.token != token || !Same(latest.Current,Current) || latest.Version != Version) throw new IOException("安装记录已更改，请重新打开安装程序。");
            if (!Installed) return;
            if (new System.Version(Version) > new System.Version(Build.Version)) throw new IOException("已安装更高版本。");
            Folder(Current);
            string id = At(Current,Marker);
            Plain(id);
            if (!File.Exists(id) || File.ReadAllText(id) != token) throw new IOException("目录与安装记录不匹配，已停止操作。");
        }

        void Register(string dir, string id, string version) {
            if (dir == null) { Registry.CurrentUser.DeleteSubKey(key,false); return; }
            using (var record = Registry.CurrentUser.CreateSubKey(key)) {
                record.SetValue("DisplayName","AgentAtlas");
                record.SetValue("Publisher","IcebearHound");
                record.SetValue("InstallLocation",dir);
                record.SetValue("AtlasId",id);
                record.SetValue("DisplayVersion",version);
                record.SetValue("DisplayIcon",At(dir,Exe));
                record.SetValue("UninstallString","\"" + At(dir,BrowserHost(version) ? Exe : Maintenance) + "\" --uninstall");
                record.SetValue("NoModify",1);
                record.SetValue("NoRepair",1);
            }
        }

        void Link(Changes tx, string path, string dir) {
            // Windows may redirect the desktop to a synced folder. Only ever
            // replace our own .lnk, never follow a link at the file itself.
            if (dir == null && !File.Exists(path)) return;
            if (File.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("请先移开同名链接：" + path);
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(path);
            if (File.Exists(path)) {
                if (!Installed || !Same((string)link.TargetPath,At(Current,Exe))) {
                    if (dir == null) return;
                    throw new IOException("已有同名快捷方式，请先改名：" + path);
                }
                tx.Retire(path,true);
            }
            if (dir == null) return;
            link = shell.CreateShortcut(path);
            link.TargetPath = At(dir,Exe);
            link.WorkingDirectory = dir;
            link.Description = "AgentAtlas";
            tx.OnError(delegate { File.Delete(path); });
            link.Save();
        }

        static void Extract(Changes tx, ZipArchive zip, string file, string dir, Action<int> count) {
            using (var source = zip.GetEntry(file).Open()) tx.Put(At(dir,file),source,count);
        }

        void CheckPanel() {
            Folder(Runtime);
            Plain(At(Runtime,Marker));
            Plain(At(Runtime,Node));
            Plain(At(Runtime,Terms));
            if (Managed && File.ReadAllText(At(Runtime,Marker)) != "AgentAtlas Codex")
                throw new IOException("面板运行时标识异常。");
            if (!Managed && Directory.Exists(Runtime) && Directory.EnumerateFileSystemEntries(Runtime).Any())
                throw new IOException("面板目录已被占用，未覆盖。");
        }

        void CheckDesktopClosed() {
            string preferences = At(Home,".codex-global-state.sqlite");
            if (!File.Exists(preferences)) return;
            Plain(preferences);
            try {
                using (File.Open(preferences,FileMode.Open,FileAccess.Read,FileShare.None)) {}
            } catch (IOException error) {
                int code = error.HResult & 65535;
                if (code != 32 && code != 33) throw;
                throw new IOException("请先保存工作并完全退出 Codex，再重试。");
            }
        }

        // Use the same audited CLI registration, conflict detection and rollback as the ZIP.
        // Its node.exe stays in the panel directory if the user keeps the panel.
        void Codex(ZipArchive zip) {
            string staging = At(Path.GetTempPath(),"atlas-panel-" + Guid.NewGuid().ToString("N"));
            using (var scratch = new Changes()) {
                scratch.Folder(staging);
                scratch.Folder(At(staging,"scripts"));
                string script = At(staging,@"scripts\install-codex.mjs");
                using (var data = Program.Resource("install-codex.mjs")) scratch.Put(script,data,delegate {});
                if (zip != null) {
                    scratch.Folder(At(staging,"dist"));
                    Extract(scratch,zip,PanelFile,At(staging,"dist"),delegate {});
                }
                var info = Program.Hidden(At(Runtime,Node), "\"" + script + "\"" + (zip == null ? " --remove" : ""));
                info.EnvironmentVariables["CODEX_HOME"] = Home;
                info.EnvironmentVariables["AGENTATLAS_SETUP_REPORT"] = "1";
                info.RedirectStandardOutput = true;
                info.StandardOutputEncoding = Encoding.UTF8;
                info.RedirectStandardError = true;
                info.StandardErrorEncoding = Encoding.UTF8;
                using (var worker = Process.Start(info)) {
                    var message = worker.StandardOutput.ReadToEndAsync();
                    string error = worker.StandardError.ReadToEnd().Trim();
                    worker.WaitForExit();
                    if (worker.ExitCode != 0) throw new IOException(error == "" ? "Codex 面板配置失败。" : error);
                    PanelMessage = message.GetAwaiter().GetResult().Trim();
                }
            }
        }

        static void CheckPackage(Stream data) {
            using (var hash = SHA256.Create()) {
                if (BitConverter.ToString(hash.ComputeHash(data)).Replace("-","").ToLowerInvariant() != Build.Digest)
                    throw new IOException("安装包不完整，请重新下载。");
            }
            data.Position = 0;
        }

        internal void Install(string path, bool shortcut, bool panel, Action<int,string> report) {
            // A null destination is the explicit panel-only action, never an invalid text box.
            string dir = path == null && panel ? null : Folder(path);
            Program.CheckStopped();
            VerifyRecord();
            if (dir == null) ValidatePlugin(); else Validate(dir,panel);
            if (panel) CheckDesktopClosed();
            string id = Guid.NewGuid().ToString("N");
            report(2,"正在校验安装包");
            using (var data = Program.Resource("payload")) {
                CheckPackage(data);
                using (var zip = new ZipArchive(data, ZipArchiveMode.Read))
                using (var tx = new Changes()) {
                    if (dir != null || Installed) StageDesktop(tx,dir,id,zip,report);
                    if (dir != null) {
                        report(75,"正在验证桌面应用");
                        Program.CheckDesktop(dir);
                    }
                    if (dir != null || Installed) {
                        report(82,"正在设置快捷方式");
                        Link(tx,startMenu,dir);
                        Link(tx,desktop,shortcut ? dir : null);
                        tx.OnError(delegate { Register(Current,token,Version); });
                        Register(dir,id,Build.Version);
                    }
                    if (PluginOnly != (dir == null)) {
                        Folder(Panel);
                        if (dir == null) {
                            tx.Folder(Panel);
                            tx.Put(Disabled,new MemoryStream(),delegate {});
                        } else {
                            if (new FileInfo(Disabled).Length != 0) throw new IOException("桌面应用偏好文件异常。");
                            tx.Retire(Disabled);
                        }
                    }
                    if (panel) {
                        report(88,"正在连接 Codex");
                        CheckPanel();
                        if (NeedsRuntime) {
                            tx.Folder(Runtime);
                            if (Managed) {
                                if (File.Exists(At(Runtime,Node)))
                                    using (File.Open(At(Runtime,Node),FileMode.Open,FileAccess.ReadWrite,FileShare.None)) {}
                                foreach (string f in new[]{Node,Terms,Marker}) tx.Retire(At(Runtime,f));
                            }
                            foreach (string f in new[]{Node,Terms}) Extract(tx,zip,f,Runtime,delegate {});
                            tx.Put(At(Runtime,Marker),new MemoryStream(Encoding.ASCII.GetBytes("AgentAtlas Codex")),delegate {});
                        }
                        Codex(zip);
                    }
                    tx.Commit();
                }
            }
            if (Installed && !Same(Current,dir)) CleanDesktop(Current,Version);
            report(100,"安装完成");
        }

        internal void Remove(bool panel, bool preference, Action<int,string> report) {
            Program.CheckStopped();
            VerifyRecord();
            using (var tx = new Changes()) {
                report(10,"正在检查所选内容");
                if (panel) {
                    CheckPanel();
                    CheckDesktopClosed();
                    if (!Managed) throw new IOException("未找到由本安装包管理的面板。");
                    if (PluginOnly && new FileInfo(Disabled).Length==0) tx.Retire(Disabled);
                    using (File.Open(At(Runtime,Node),FileMode.Open,FileAccess.ReadWrite,FileShare.None)) {}
                }
                if (preference && HasPreference) tx.Retire(Preference);
                if (Installed) {
                    StageDesktop(tx,null,null,null,report);
                    Link(tx,startMenu,null);
                    Link(tx,desktop,null);
                    tx.OnError(delegate { Register(Current,token,Version); });
                    Register(null,null,null);
                }
                report(55,"正在移除所选内容");
                if (panel) {
                    Codex(null);
                    foreach (string file in new[]{Node,Terms,Marker}) tx.Retire(At(Runtime,file));
                }
                tx.Commit();
            }
            if (panel) TryEmpty(Runtime);
            if (Installed) CleanDesktop(Current,Version);
            report(100,Installed ? "卸载完成" : "清理完成");
        }
    }
}
