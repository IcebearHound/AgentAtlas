using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.IO.Pipes;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;

namespace Atlas {
    internal sealed partial class Installation {
        internal Func<ProcessStartInfo,Process> RequestConsent = Process.Start;

        static void CleanDesktop(string dir,string version) {
            if (!BrowserHost(version)) foreach (var sub in Subdirs) TryEmpty(At(dir,sub));
            TryEmpty(dir);
        }
        static void DesktopFiles(Changes tx,string old,string version,string dest,string id,ZipArchive zip,Action<int> count) {
            if (old!=null)
                foreach (string name in Owned(version).Concat(new[]{Marker})) tx.Retire(At(old,name));
            if (dest==null) return;
            tx.Folder(dest);
            foreach (var sub in Subdirs) {
                string path=At(dest,sub);
                Plain(path);
                tx.Folder(path);
            }
            foreach (string name in Files) Extract(tx,zip,name,dest,count);
            tx.Put(At(dest,Marker),new MemoryStream(Encoding.ASCII.GetBytes(id)),delegate {});
        }

        // Attempt only product files as the caller. A failed attempt must roll
        // back completely before crossing the privilege boundary. On a move,
        // do not unnecessarily elevate the writable half of the operation.
        bool LocalFiles(Changes tx,string old,string dest,string id,ZipArchive zip,Action<int> count) {
            var part = new Changes();
            bool accepted = false;
            try {
                DesktopFiles(part,old,Version,dest,id,zip,count);
                tx.Include(part.Commit,part.Dispose);
                accepted = true;
                return true;
            } catch (UnauthorizedAccessException) {
                if (Administrator()) throw;
                return false;
            } finally {
                if (!accepted) part.Dispose();
            }
        }

        void StageDesktop(Changes tx,string dest,string id,ZipArchive zip,Action<int,string> report) {
            string old = Current;
            if (old!=null) {
                foreach (string name in Owned(Version).Concat(new[]{Marker})) {
                    var file = At(old,name);
                    Plain(file);
                    if (!File.Exists(file)) continue;
                    if ((File.GetAttributes(file) & FileAttributes.ReadOnly)!=0)
                        throw new IOException("请先取消文件的只读属性：" + file);
                    try {
                        Changes.AfterUnlock(file, path => { using (File.Open(path,FileMode.Open,FileAccess.Read,FileShare.None)) {} });
                    } catch (IOException ex) {
                        int code = ex.HResult & 65535;
                        if (code!=32 && code!=33) throw;
                        throw new IOException("文件正在使用，请退出 AgentAtlas 后重试：" + name,ex);
                    }
                }
            }
            long copied = 0;
            int last = dest==null ? 10 : 8;
            Action<int> count = n => {
                copied += n;
                int p = 8 + (int)(copied*65/Build.Size);
                if (p!=last) report(last=p,"正在安装工作台");
            };
            bool replace = old!=null && Same(old,dest);
            if (dest!=null && LocalFiles(tx,replace ? old : null,dest,id,zip,count)) dest=null;
            if (replace && dest==null) return;
            if (!replace && old!=null && LocalFiles(tx,old,null,null,null,delegate {})) old=null;
            if (dest==null && old==null) return;

            if (old!=null) ProtectedPath(old);
            if (dest!=null) ProtectedPath(dest);
            report(last,"请在 Windows 中确认管理员权限");
            var channel = new FileChannel();
            try {
                channel.Connect(RequestConsent);
                report(last,"正在处理受保护目录");
                channel.Prepare(old,old==null ? null : token,dest,dest==null ? null : id);
                tx.Include(channel.Commit,channel.Rollback);
            } catch {
                channel.Dispose();
                throw;
            }
        }

        static bool Administrator() {
            using (var user = WindowsIdentity.GetCurrent())
                return new WindowsPrincipal(user).IsInRole(WindowsBuiltInRole.Administrator);
        }

        // Only a dedicated product directory or a direct application directory
        // below Program Files is eligible. Never use elevation for Windows,
        // other profiles, boot/recovery metadata or a redirected drive.
        static void ProtectedPath(string path) {
            if (!Same(path,Folder(path))) throw new IOException("请使用实际安装路径。");
            string root = Path.GetPathRoot(path);
            string top = path.Substring(root.Length).Split('\\')[0];
            string parent = Path.GetDirectoryName(path);
            string windows = Special(Environment.SpecialFolder.Windows);
            string users = Path.GetDirectoryName(Special(Environment.SpecialFolder.UserProfile));
            var excluded = new[]{"boot","recovery","system volume information","$recycle.bin","efi","perflogs","$windows.~bt"};
            if (excluded.Any(name=>Same(top,name)) || top.StartsWith("$") ||
                new[]{windows,Special(Environment.SpecialFolder.CommonApplicationData),users}
                  .Any(p=>!string.IsNullOrEmpty(p) && (Same(path,p) || path.StartsWith(p+"\\",StringComparison.OrdinalIgnoreCase))) ||
                !(Same(Path.GetFileName(path),"AgentAtlas") || Same(parent,Special(Environment.SpecialFolder.ProgramFiles)) ||
                  Same(parent,Special(Environment.SpecialFolder.ProgramFilesX86))))
                throw new IOException("请选择专用的 AgentAtlas 子目录或恢复默认安装位置。");
            if (!Directory.Exists(parent)) throw new IOException("请先选择已有的应用目录，再安装到 AgentAtlas 子目录。");
        }

        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
        static extern SafeFileHandle CreateFile(string name,uint access,FileShare share,IntPtr sa,
            FileMode mode,uint flags,IntPtr template);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
        static extern uint GetFinalPathNameByHandle(SafeFileHandle file,StringBuilder name,uint length,uint flags);

        // Pin each path component (no delete/write sharing) before using its
        // descendant. Only create the final product directory. Keep the pins
        // through rollback, including the wait for the user's startup checks.
        sealed class Folders : IDisposable {
            readonly List<SafeFileHandle> locks = new List<SafeFileHandle>();
            readonly HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            internal readonly List<string> Created = new List<string>();
            internal void Lock(string path,bool create) {
                ProtectedPath(path);
                Pin(path,create);
            }
            internal void LockRuntime(string dir,bool create) {
                foreach (var sub in Subdirs) {
                    string path=At(dir,sub);
                    if (create || Directory.Exists(path)) Pin(path,create);
                }
            }
            void Pin(string path,bool create) {
                string part = Path.GetPathRoot(path);
                foreach (string leaf in path.Substring(part.Length).Split('\\')) {
                    part = At(part,leaf);
                    if (!seen.Add(part)) continue;
                    if (create && Same(part,path) && !Directory.Exists(part)) {
                        Directory.CreateDirectory(part);
                        Created.Add(part);
                    }
                    // FILE_READ_ATTRIBUTES, BACKUP_SEMANTICS | OPEN_REPARSE_POINT
                    var handle = CreateFile(part,0x80,FileShare.Read,IntPtr.Zero,FileMode.Open,0x02200000,IntPtr.Zero);
                    if (handle.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
                    locks.Add(handle);
                    var actual = new StringBuilder(512);
                    uint size = GetFinalPathNameByHandle(handle,actual,(uint)actual.Capacity,0);
                    if (size==0 || size>=actual.Capacity || !Same(actual.ToString(),@"\\?\"+part) ||
                        (File.GetAttributes(part)&FileAttributes.ReparsePoint)!=0)
                        throw new IOException("目录发生跳转，未执行管理员操作。");
                }
                // Never place privileged backups or new binaries in a directory
                // that another ordinary user can change during the transaction.
                var acl = Directory.GetAccessControl(path);
                var rules = acl.GetAccessRules(true,true,typeof(SecurityIdentifier));
                SecurityIdentifier admin;
                using (var me = WindowsIdentity.GetCurrent()) admin = me.User;
                if (!Trusted((SecurityIdentifier)acl.GetOwner(typeof(SecurityIdentifier)),admin))
                    throw new IOException("目录归属不明，请改用个人目录。");
                const FileSystemRights write = FileSystemRights.Write | FileSystemRights.Delete |
                    FileSystemRights.DeleteSubdirectoriesAndFiles | FileSystemRights.ChangePermissions | FileSystemRights.TakeOwnership;
                foreach (FileSystemAccessRule rule in rules) {
                    if (rule.AccessControlType!=AccessControlType.Allow || (rule.FileSystemRights & write)==0 ||
                        (rule.PropagationFlags & PropagationFlags.InheritOnly)!=0) continue;
                    if (!Trusted((SecurityIdentifier)rule.IdentityReference,admin))
                        throw new IOException("目录允许其他用户写入，请改用个人目录。");
                }
            }
            static bool Trusted(SecurityIdentifier sid,SecurityIdentifier admin) {
                return sid.IsWellKnown(WellKnownSidType.BuiltinAdministratorsSid) ||
                    sid.IsWellKnown(WellKnownSidType.LocalSystemSid) || sid.Equals(admin) ||
                    sid.Value=="S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464"; // TrustedInstaller
            }
            public void Dispose() {
                foreach (var handle in locks.AsEnumerable().Reverse()) handle.Dispose();
            }
        }

        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe,out int pid);
        [DllImport("kernel32.dll",SetLastError=true)]
        static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out int pid);
        [DllImport("advapi32.dll",SetLastError=true)]
        static extern bool OpenProcessToken(IntPtr process,uint access,out SafeAccessTokenHandle token);

        // Both sides must be the same running setup (or the same maintenance
        // copy). No control files in TEMP, arbitrary sources or shell arguments.
        sealed class FileChannel : IDisposable {
            readonly string name = Guid.NewGuid().ToString("N");
            NamedPipeServerStream pipe;
            Process process;
            BinaryWriter output;
            BinaryReader input;
            public void Connect(Func<ProcessStartInfo,Process> launch) {
                var security = new PipeSecurity();
                using (var me = WindowsIdentity.GetCurrent())
                    security.AddAccessRule(new PipeAccessRule(me.User,PipeAccessRights.FullControl,AccessControlType.Allow));
                security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null),
                    PipeAccessRights.ReadWrite,AccessControlType.Allow));
                pipe = new NamedPipeServerStream("AgentAtlas-"+name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous,4096,4096,security);
                try {
                    process = launch(new ProcessStartInfo(Program.App.Location,"--desktop-files "+name) {
                        Verb="runas",UseShellExecute=true,WorkingDirectory=Environment.SystemDirectory
                    });
                } catch (Win32Exception e) {
                    if (e.NativeErrorCode==1223) throw new IOException("已取消授权。可改用个人目录，或重试并允许管理员操作。");
                    throw;
                }
                if (process==null) throw new IOException("未启动管理员文件操作。");
                var connect = pipe.BeginWaitForConnection(null,null);
                using (var wait = connect.AsyncWaitHandle) {
                    if (!wait.WaitOne(TimeSpan.FromSeconds(20))) throw new IOException("管理员操作未连接，请重试。");
                    pipe.EndWaitForConnection(connect);
                }
                int pid;
                if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle,out pid) || pid!=process.Id)
                    throw new IOException("无法核对管理员进程。");
                output = new BinaryWriter(pipe,Encoding.UTF8,true);
                input = new BinaryReader(pipe,Encoding.UTF8,true);
            }
            void Reply() {
                string answer = input.ReadString();
                if (answer!="OK") throw new IOException(answer);
            }
            public void Prepare(string old,string token,string dest,string id) {
                foreach (string field in new[]{old,token,dest,id}) output.Write(field ?? "");
                output.Flush();
                Reply();
            }
            void Finish(bool keep) {
                if (pipe==null) return;
                try {
                    output.Write(keep);
                    output.Flush();
                    Reply();
                } finally { Dispose(); }
            }
            public void Commit() { Finish(true); }
            public void Rollback() { Finish(false); }
            public void Dispose() {
                if (pipe!=null) { pipe.Dispose(); pipe=null; }
                if (process!=null) { process.Dispose(); process=null; }
            }
        }

        static string Caller(NamedPipeClientStream pipe) {
            int pid;
            if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle,out pid)) throw new IOException("无法确认安装程序。");
            using (var peer = Process.GetProcessById(pid))
            using (var current = Process.GetCurrentProcess()) {
                SafeAccessTokenHandle token;
                if (peer.SessionId!=current.SessionId || !Same(peer.MainModule.FileName,Program.App.Location) ||
                    !OpenProcessToken(peer.Handle,8,out token))
                    throw new IOException("安装程序身份不匹配。");
                using (token)
                using (var user = new WindowsIdentity(token.DangerousGetHandle())) return user.User.Value;
            }
        }

        static string VerifyOwner(string sid,string old,string token) {
            string version;
            using (var key = Registry.Users.OpenSubKey(sid+"\\"+RegistryPath)) {
                if (key==null || !Same(key.GetValue("InstallLocation") as string,old) ||
                    key.GetValue("AtlasId") as string!=token)
                    throw new IOException("无法确认原用户的安装记录。");
                version = key.GetValue("DisplayVersion") as string;
                if (new System.Version(version)>new System.Version(Build.Version)) throw new IOException("已安装更高版本。");
            }
            foreach (var name in Owned(version).Concat(new[]{Marker})) Plain(At(old,name));
            var marker = At(old,Marker);
            var host = At(old,Exe);
            if (new FileInfo(marker).Length!=32 || File.ReadAllText(marker)!=token ||
                FileVersionInfo.GetVersionInfo(host).ProductName!="AgentAtlas")
                throw new IOException("目录与 AgentAtlas 安装记录不匹配。");
            if (BrowserHost(version)) {
                if (!File.Exists(At(old,"server.cjs"))) throw new IOException("原安装目录不完整。");
                NotNewer(At(old,"server.cjs"),"// AgentAtlas Portable v");
            } else if (FileVersionInfo.GetVersionInfo(At(old,Maintenance)).ProductName!="AgentAtlas")
                throw new IOException("原安装目录不完整。");
            return version;
        }

        static string Field(BinaryReader input) {
            string value = input.ReadString();
            return value=="" ? null : value;
        }
        static void VerifyPair(string path,string id) {
            Guid parsed;
            if (path==null ? id!=null : !Guid.TryParseExact(id,"N",out parsed))
                throw new IOException("安装标识无效。");
        }

        static void ApplyProtected(string sid,BinaryReader input,BinaryWriter output) {
            string old=Field(input), token=Field(input), dest=Field(input), id=Field(input);
            VerifyPair(old,token);
            VerifyPair(dest,id);
            if (old==null && dest==null) throw new IOException("缺少目标目录。");
            bool committed = false;
            string version = null;
            var folders = new Folders();
            try {
                using (folders)
                using (var tx = new Changes()) {
                    if (old!=null) {
                        folders.Lock(old,false);
                        version=VerifyOwner(sid,old,token);
                        if (!BrowserHost(version)) folders.LockRuntime(old,false);
                    }
                    if (dest!=null) {
                        using (var data = Program.Resource("payload")) {
                            if (data==null) throw new IOException("请使用完整安装器。");
                            CheckPackage(data);
                            folders.Lock(dest,true);
                            if (!Same(old,dest) && Directory.EnumerateFileSystemEntries(dest).Any())
                                throw new IOException("目标目录不为空，未覆盖文件。");
                            folders.LockRuntime(dest,true);
                            using (var zip = new ZipArchive(data,ZipArchiveMode.Read))
                                DesktopFiles(tx,old,version,dest,id,zip,delegate {});
                        }
                    } else DesktopFiles(tx,old,version,null,null,null,delegate {});
                    output.Write("OK");
                    output.Flush();
                    // Pipe closure (including a crashed caller) unwinds Changes.
                    if (input.ReadBoolean()) { tx.Commit(); committed=true; }
                }
            } finally {
                if (!committed) foreach (var dir in folders.Created.AsEnumerable().Reverse()) TryEmpty(dir);
                if (committed && old!=null && !Same(dest,old)) CleanDesktop(old,version);
            }
            output.Write("OK");
            output.Flush();
        }

        internal static int FileWorker(string name) {
            Guid guid;
            if (!Guid.TryParseExact(name,"N",out guid) || !Administrator()) return 2;
            try {
                using (var pipe = new NamedPipeClientStream(".","AgentAtlas-"+name,PipeDirection.InOut,
                    PipeOptions.None,TokenImpersonationLevel.Identification)) {
                    pipe.Connect(10000);
                    string sid = Caller(pipe);
                    var output = new BinaryWriter(pipe,Encoding.UTF8,true);
                    try { ApplyProtected(sid,new BinaryReader(pipe,Encoding.UTF8,true),output); }
                    catch (Exception ex) {
                        output.Write(ex is UnauthorizedAccessException ? "管理员也没有写入权限，请更换安装目录。" : ex.Message);
                        output.Flush();
                        return 1;
                    }
                }
                return 0;
            } catch { return 1; }
        }
    }
}
