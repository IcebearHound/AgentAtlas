using System;
using System.IO;
using System.IO.Compression;
using System.ComponentModel;
using System.Diagnostics;
using System.Security.Principal;

namespace Atlas {
    // Only linked into the explicit, interactive smoke test. The elevated
    // entry point, payload, consent broker and transaction are production code.
    internal sealed partial class Installation {
        [STAThread]
        public static int Main(string[] args) {
            if (args.Length>0 && args[0]=="--desktop-files") return Program.Main(args);
            if (args.Length!=1 || args[0]!="--confirm-uac" || Administrator()) return 2;
            Console.OutputEncoding=System.Text.Encoding.UTF8;
            try {
                var id = Guid.NewGuid().ToString("N");
                var dest = At(Special(Environment.SpecialFolder.ProgramFiles),"AgentAtlas UAC Test-"+id);
                if (Directory.Exists(dest) || File.Exists(dest)) throw new IOException("Test path occupied");
                var source = Environment.GetEnvironmentVariable("CODEX_HOME");
                var test = new Installation(@"Software\AgentAtlasTest-"+id,source,source,source);
                int prompts=0;
                test.RequestConsent = delegate(ProcessStartInfo info) {
                    if (info.Verb!="runas" || !info.UseShellExecute || info.FileName!=Program.App.Location)
                        throw new Exception("Not a self-elevation request");
                    if (++prompts==1) throw new Win32Exception(1223);
                    if (prompts!=2) throw new Exception("Duplicate UAC");
                    return Process.Start(info);
                };
                Action<int,string> log=(percent,message)=>Console.WriteLine(message);
                using (var stream=Program.Resource("payload")) {
                    CheckPackage(stream);
                    using (var zip=new ZipArchive(stream,ZipArchiveMode.Read)) {
                        try {
                            using (var attempt=new Changes()) test.StageDesktop(attempt,dest,id,zip,log);
                            throw new Exception("No access denial");
                        } catch (IOException e) {
                            if (!e.Message.Contains("已取消授权") || Directory.Exists(dest)) throw;
                        }
                        using (var tx=new Changes()) {
                            test.StageDesktop(tx,dest,id,zip,log);
                            if (Administrator() || prompts!=2 || File.ReadAllText(At(dest,Marker))!=id)
                                throw new Exception("Unexpected parent identity or marker");
                            foreach (var file in Files) {
                                if (new FileInfo(At(dest,file)).Length!=zip.GetEntry(file).Length)
                                    throw new Exception("Missing or incomplete: "+file);
                            }
                            Console.WriteLine("PASS: non-admin parent, protected payload and marker");
                            // No commit: simulate failure before user registration.
                        }
                    }
                }
                if (Directory.Exists(dest)) throw new Exception("Rollback failed: "+dest);
                Console.WriteLine("PASS: simulated cancellation, real UAC, protected rollback and directory cleanup");
                return 0;
            } catch (Exception e) { Console.Error.WriteLine(e); return 1; }
        }
    }
}
