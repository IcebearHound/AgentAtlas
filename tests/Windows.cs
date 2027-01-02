using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;

// Load the actual candidate and its resources, with private shortcuts, HKCU key and CODEX_HOME.
internal static class WindowsChecks {
    const BindingFlags All = BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public;
    static Assembly setup;
    static string root, key, output, menu, desk, home;
    static object Create(Assembly assembly, string name, params object[] args) {
        return Activator.CreateInstance(assembly.GetType("Atlas."+name,true),All,null,args,null);
    }
    static object Model(Assembly assembly) { return Create(assembly,"Installation",key,desk,menu,root,root); }
    static void PrivateTray(Assembly assembly) {
        var field=assembly.GetType("Atlas.Program").GetField("Tray",BindingFlags.NonPublic|BindingFlags.Static);
        field.SetValue(null,@"Local\"+Path.GetFileName(key));
    }
    static object Call(object item,string method,params object[] args) {
        return item.GetType().GetMethod(method,All).Invoke(item,args);
    }
    static void Check(bool pass,string detail) { if (!pass) throw new Exception(detail); }
    static T Get<T>(Window win,string name) { return (T)((FrameworkElement)win.Content).FindName(name); }
    static void Click(Window w,string name) {
        var button=Get<Button>(w,name);
        Check(button.IsEnabled,"Disabled: "+name);
        button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    }
    static void Render(Window w,string name) {
        var view=(FrameworkElement)w.Content;
        var size=new Size(1000,640);
        view.Measure(size);
        view.Arrange(new Rect(size));
        view.UpdateLayout();
        var target=new RenderTargetBitmap(1000,640,96,96,PixelFormats.Pbgra32);
        target.Render(view);
        var png=new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(target));
        using (var f=File.Create(Path.Combine(output,name+".png"))) png.Save(f);
    }
    static void Submit(Window w) {
        var task=(Task)Call(w,"Submit");
        while (!task.IsCompleted) Dispatcher.CurrentDispatcher.Invoke(DispatcherPriority.Background,new Action(delegate {}));
        task.GetAwaiter().GetResult();
        Check(Get<TextBlock>(w,"Error").Text=="",Get<TextBlock>(w,"Error").Text);
    }
    static void Mode(Window w,bool only) {
        var toggle=Get<CheckBox>(w,"PluginOnly");
        toggle.IsChecked=only;
        toggle.RaiseEvent(new RoutedEventArgs(CheckBox.ClickEvent));
        Check(Get<CheckBox>(w,"Desktop").IsEnabled!=only,"Desktop shortcut mode");
        Check(Get<CheckBox>(w,"Panel").IsEnabled!=only,"Panel mode");
    }
    static Action<int,string> report = (p,t)=> { if (p==100) Console.WriteLine("100%: " + t); };
    static void ExpectError(Action action,string hint) {
        try { action(); }
        catch (TargetInvocationException ex) {
            Check(ex.InnerException.Message.Contains(hint),ex.InnerException.ToString());
            return;
        }
        throw new Exception("Expected rejection: "+hint);
    }
    static void RuntimeRollback() {
        string path=Path.Combine(root,"node.exe");
        File.WriteAllText(path,"previous runtime");
        var changes=Create(setup,"Changes");
        Call(changes,"Retire",path,false);
        using (var data=new MemoryStream(new byte[]{1,2,3}))
            Call(changes,"Put",path,data,new Action<int>(n=>{}));
        using (var held=File.OpenRead(path)) {
            var release=Task.Run(()=> { Thread.Sleep(120); held.Dispose(); });
            try { ((IDisposable)changes).Dispose(); }
            finally { release.Wait(); }
        }
        Check(File.ReadAllText(path)=="previous runtime","Lost previous runtime after a transient sharing violation");
        Console.WriteLine("PASS: rollback restores the previous runtime after a short-lived file lock");
    }
    static void Test(string mode) {
        Directory.CreateDirectory(menu);
        Directory.CreateDirectory(desk);
        Directory.CreateDirectory(home);
        PrivateTray(setup);
        var type=setup.GetType("Atlas.Installation");
        var detected=(string)type.GetMethod("PreferredDrive",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,null);
        var d=new DriveInfo(@"D:\");
        Check(detected==(d.DriveType==DriveType.Fixed && d.IsReady ? @"D:\" : null),"D: availability");
        var withD=(Window)Create(setup,"SetupWindow",Create(setup,"Installation",key,desk,menu,root,@"D:\"),false);
        Check(Get<TextBox>(withD,"Location").Text==@"D:\Program Files\AgentAtlas","Wrong D: location");
        var personal=Path.Combine(root,"AgentAtlas");
        var fallback=(Window)Create(setup,"SetupWindow",Create(setup,"Installation",key,desk,menu,root,null),false);
        Check(Get<TextBox>(fallback,"Location").Text==personal && Get<Button>(fallback,"Personal").Visibility==Visibility.Collapsed,
            "Unavailable D: must use the personal folder");
        Get<TextBox>(fallback,"Location").Text=@"C:\";
        Click(fallback,"Reset");
        Check(Get<TextBox>(fallback,"Location").Text==personal,"Missing D: reset");
        // Read-only preview: an occupied default must stay blocked in the isolated profile.
        Render(detected==null ? fallback : withD,"install");
        // The temporary directory acts as the fixed drive for all file transactions.
        var preferred=Path.Combine(root,"Program Files","AgentAtlas");
        var candidate=Model(setup);
        string opened=null;
        var w=(Window)Create(setup,"SetupWindow",candidate,false,new Action<string>(path=>opened=path));
        var option=Get<CheckBox>(w,"Panel");
        Check(option.IsEnabled && option.IsChecked==true,"Codex panel must default to on");
        var location=Get<TextBox>(w,"Location");
        Check(location.Text==preferred && !Directory.Exists(Path.GetDirectoryName(preferred)),"Fresh installation default");
        Click(w,"Personal");
        Check(location.Text==personal && Get<Button>(w,"Go").IsEnabled,"Personal folder shortcut");
        Click(w,"Reset");
        Check(location.Text==preferred && option.IsChecked==true,"Reset must preserve panel selection");
        location.Text=@"D:\Applications\AgentAtlas";
        Render(w,"custom");
        location.Text=@"C:\";
        Check(!Get<Button>(w,"Go").IsEnabled,"Accepted root");
        Render(w,"invalid");
        Click(w,"Reset");
        Check(location.Text==preferred && Get<Button>(w,"Go").IsEnabled,"Default invalid: "+Get<TextBlock>(w,"Space").Text);
        Console.WriteLine("PASS: D: default, unavailable drive fallback, personal directory and reset");
        var routes=w.GetType().GetProperty("Lights",All).GetValue(w);
        Call(routes,"Motion",true,true);
        Call(routes,"Pointer",new Point(453,103));
        Render(w,"motion");
        Click(w,"Motion");
        Check(!(bool)routes.GetType().GetProperty("Playing",All).GetValue(routes),"Motion did not pause");
        if (mode=="preview") return;
        RuntimeRollback();

        var folder=Path.Combine(root,"桌面程序 A");
        var second=Path.Combine(root,"工作台 & B");
        var target=Path.Combine(folder,"resources","app.asar");
        var link=Path.Combine(desk,"AgentAtlas.lnk");
        var start=Path.Combine(menu,"AgentAtlas.lnk");
        var config=Path.Combine(home,"config.toml");
        var panel=Path.Combine(home,"agentatlas","agentatlas-mcp.cjs");
        File.WriteAllText(config,"project_root_markers = [\".git\"]\n");
        location.Text=folder;
        using (File.OpenRead(Path.Combine(home,".codex-global-state.sqlite"))) {
            ExpectError(()=>Call(candidate,"Install",folder,true,true,report),"完全退出 Codex");
            Check(!File.Exists(target) && !File.Exists(panel),"Changed an active profile");
        }
        Submit(w);
        Render(w,"success");
        Check(Get<TextBlock>(w,"Result").Text.Contains("已固定 Codex 面板"),Get<TextBlock>(w,"Result").Text);
        Check(opened==Path.GetFullPath(Path.Combine(folder,"AgentAtlas.exe")),"Wrong launch path: "+opened);
        Check(File.Exists(link) && File.Exists(start) && File.Exists(panel),"Missing shortcuts or panel");
        using (var entry=Registry.CurrentUser.OpenSubKey(key)) {
            Check((string)entry.GetValue("UninstallString")=="\""+Path.GetFullPath(Path.Combine(folder,"AgentAtlas-Maintenance.exe"))+"\" --uninstall","Wrong maintenance command");
        }
        Check(File.ReadAllText(config).Contains("mcp_servers.agentatlas"),"Registration");
        Check(File.Exists(target) && !File.Exists(Path.Combine(folder,"server.cjs")) &&
            !File.Exists(Path.Combine(folder,"node.exe")) && !File.Exists(Path.Combine(folder,"AgentAtlas.html")),"Desktop must use Electron only");
        var product=System.Diagnostics.FileVersionInfo.GetVersionInfo(opened);
        Check(product.ProductName=="AgentAtlas" && product.ProductVersion.StartsWith(setup.GetName().Version.ToString(3)),"Desktop version");
        var test = new System.Diagnostics.ProcessStartInfo(Environment.GetEnvironmentVariable("ATLAS_TEST_NODE"),
            "--experimental-strip-types \"" + Environment.GetEnvironmentVariable("ATLAS_TEST_SCRIPT") + "\" \"" + opened + "\" \"" + output + "\" " + key);
        test.UseShellExecute=false;
        test.CreateNoWindow=true;
        test.RedirectStandardError=true;
        using (var child=System.Diagnostics.Process.Start(test)) {
            string error=child.StandardError.ReadToEnd();
            child.WaitForExit();
            Check(child.ExitCode==0,"Electron UI check failed: "+error);
        }
        var marker=Path.Combine(home,"agentatlas",".updates-disabled");
        File.WriteAllText(marker,"");
        var notes=Directory.CreateDirectory(Path.Combine(home,"agentatlas","routes")).FullName;
        File.WriteAllText(Path.Combine(notes,"notes.json"),"{}");
        File.WriteAllText(Path.Combine(folder,"mine.txt"),"preserve");
        var current=Model(setup);
        using (File.OpenRead(opened)) {
            ExpectError(()=>Call(current,"Remove",false,false,report),"文件正在使用");
            Check(File.Exists(target) && File.Exists(start),"Locked executable must prevent removal");
        }
        var repair=(Window)Create(setup,"SetupWindow",current,false);
        Check(Get<TextBox>(repair,"Location").Text==Path.GetFullPath(folder),"Reinstall must keep the original location");
        Click(repair,"Reset");
        Check(Get<TextBox>(repair,"Location").Text==preferred,"Explicit migration to default");
        ExpectError(()=>Call(current,"Install",folder,false,true,
            new Action<int,string>((p,t)=> { if(p==88)throw new IOException("rollback"); })),"rollback");
        Check(File.Exists(link) && File.Exists(target),"Failed install lost shortcuts or desktop");
        // Legacy tray installations must retain downgrade protection and migrate without leftovers.
        var oldServer=Path.Combine(folder,"server.cjs");
        using (var entry=Registry.CurrentUser.OpenSubKey(key,true)) entry.SetValue("DisplayVersion","0.1.1");
        var files=(string[])setup.GetType("Build").GetField("Desktop").GetValue(null);
        foreach (var file in files.Except(new[]{"AgentAtlas.exe","LICENSE.txt","THIRD_PARTY_NOTICES.txt"}))
            File.Delete(Path.Combine(folder,file));
        File.WriteAllText(oldServer,"// AgentAtlas Portable v99.0.0\n");
        ExpectError(()=>Call(Model(setup),"Install",folder,false,true,report),"更高版本");
        File.WriteAllText(oldServer,"// AgentAtlas Portable v0.1.1\n");
        File.WriteAllText(Path.Combine(folder,"AgentAtlas.html"),"legacy");
        var runtime=Path.Combine(home,"agentatlas","desktop-runtime","node.exe");
        File.Delete(runtime);
        Call(Model(setup),"Install",folder,false,true,report);
        Check(File.Exists(target) && !File.Exists(oldServer) && !File.Exists(Path.Combine(folder,"AgentAtlas.html")),"Migration from tray");
        Check(File.Exists(runtime),"Panel runtime not repaired");
        Check(!File.Exists(link) && File.Exists(start),"Desktop opt out");
        Console.WriteLine("PASS: rollback, migration from the browser launcher and Codex runtime repair");
        Call(Model(setup),"Install",second,true,false,report);
        Check(!File.Exists(target) && File.Exists(Path.Combine(folder,"mine.txt")),"Relocation");
        var copy=Path.Combine(second,"maintenance.exe");
        File.Copy(Path.Combine(second,"AgentAtlas-Maintenance.exe"),copy);
        var app=Assembly.LoadFile(copy);
        PrivateTray(app);
        var installed=Model(app);
        var maintenance=(Window)Create(app,"SetupWindow",installed,true);
        Render(maintenance,"remove");
        Click(maintenance,"All"); Click(maintenance,"Go");
        Render(maintenance,"review");
        Click(maintenance,"Back");
        Check(Get<CheckBox>(maintenance,"RemovePanel").IsChecked==true,"Lost selection on return");
        Check(File.Exists(Path.Combine(second,"AgentAtlas.exe")),"Review removed files");
        Click(maintenance,"All");
        Click(maintenance,"Go");
        Submit(maintenance);
        Check(!File.Exists(link) && !File.Exists(start) && File.Exists(panel) && File.Exists(marker),"Keep independent panel");
        var clean=Model(setup);
        var cleanup=(Window)Create(setup,"SetupWindow",clean,false);
        Check(Get<CheckBox>(cleanup,"Panel").IsChecked==true,"Managed panel should update by default");
        Click(cleanup,"Uninstall");
        Click(cleanup,"All");
        Click(cleanup,"Go");
        Render(cleanup,"cleanup");
        Submit(cleanup);
        string result=File.ReadAllText(config);
        Check(!File.Exists(panel) && !File.Exists(marker) && result.Contains("project_root_markers") && !result.Contains("mcp_servers.agentatlas"),"Remove panel");
        Check(File.Exists(Path.Combine(notes,"notes.json")),"Lost notes");
        string foreign="[mcp_servers.agentatlas]\ncommand = \"existing-tool\"\n";
        File.WriteAllText(config,foreign);
        ExpectError(()=>Call(Model(setup),"Install",Path.Combine(root,"conflict"),true,true,report),"已有不同");
        Check(!File.Exists(runtime) && !File.Exists(link) && !File.Exists(start) && File.ReadAllText(config)==foreign,
            "Failed registration should leave the existing service untouched and roll back the desktop");
        var desktopOnly=(Window)Create(setup,"SetupWindow",Model(setup),false,new Action<string>(path=>opened=path));
        var toggle=Get<CheckBox>(desktopOnly,"Panel");
        toggle.IsChecked=false;
        toggle.RaiseEvent(new RoutedEventArgs(CheckBox.ClickEvent));
        Submit(desktopOnly);
        Check(opened==Path.GetFullPath(Path.Combine(preferred,"AgentAtlas.exe")) && File.Exists(opened) &&
            !File.Exists(panel) && !File.Exists(runtime) && File.ReadAllText(config)==foreign,
            "Opting out must install only the desktop");
        Call(Model(setup),"Remove",false,false,report);
        Console.WriteLine("PASS: relocation, selective cleanup and desktop-only installation");
        File.WriteAllText(config,"project_root_markers = [\".git\"]\n");
        var plug=(Window)Create(setup,"SetupWindow",Model(setup),false,new Action<string>(path=>{throw new Exception("Unexpected launch");}));
        Get<TextBox>(plug,"Location").Text=@"C:\";
        Mode(plug,true);
        Render(plug,"plugin-only");
        Check(Get<Button>(plug,"Go").IsEnabled,"Plugin-only should ignore desktop location");
        Submit(plug);
        var disabled=Path.Combine(home,"agentatlas",".desktop-disabled");
        Check(File.Exists(panel) && File.Exists(runtime) && File.Exists(disabled) &&
            !File.Exists(link) && !File.Exists(start) && !Directory.Exists(preferred) &&
            Registry.CurrentUser.OpenSubKey(key)==null && Get<TextBlock>(plug,"Error").Text=="","Panel only should not install or launch Electron");
        var upgrade=(Window)Create(setup,"SetupWindow",Model(setup),false,new Action<string>(path=>opened=path));
        Check(Get<CheckBox>(upgrade,"PluginOnly").IsChecked==true,"Plugin mode not retained");
        Mode(upgrade,false);
        Submit(upgrade);
        Check(File.Exists(opened) && !File.Exists(disabled),"Desktop not re-enabled");
        var downgrade=(Window)Create(setup,"SetupWindow",Model(setup),false,new Action<string>(path=>opened=path));
        Mode(downgrade,true);
        Submit(downgrade);
        Check(!File.Exists(opened) && File.Exists(disabled) && File.Exists(runtime) && File.Exists(panel),"Switch to plugin only");
        Call(Model(setup),"Remove",true,false,report);
        Check(!File.Exists(disabled) && !File.Exists(runtime) && !File.Exists(panel),"Plugin-only cleanup");
        File.WriteAllText(panel,"independent");
        var existing=(Window)Create(setup,"SetupWindow",Model(setup),false);
        var separate=Get<CheckBox>(existing,"Panel");
        Check(!separate.IsEnabled && separate.IsChecked==false && Get<Button>(existing,"Go").IsEnabled,
            "An independent installation must be left alone");
        Check(Registry.CurrentUser.OpenSubKey(key)==null,"Stale uninstall entry");
        Console.WriteLine("PASS: Windows setup, WPF, Electron, plugin-only, Codex, rollback, reinstall, move, shortcuts, removal and selective cleanup");
    }

    [STAThread]
    public static int Main(string[] args) {
        Console.OutputEncoding=System.Text.Encoding.UTF8;
        setup=Assembly.LoadFile(args[0]);
        root=args[1]; output=args[2];
        desk=Path.Combine(root,"Desktop");
        menu=Path.Combine(root,"Programs");
        home=Environment.GetEnvironmentVariable("CODEX_HOME");
        if (home!=Path.Combine(root,"本机 用户") || !Path.GetFileName(root).StartsWith("atlas-windows-")) return 2;
        key=@"Software\AgentAtlasTest-"+Guid.NewGuid().ToString("N");
        try {
            var app=new Application();
            SynchronizationContext.SetSynchronizationContext(new DispatcherSynchronizationContext());
            Test(args[3]);
            app.Shutdown();
            return 0;
        } catch (Exception e) {
            Console.Error.WriteLine(e);
            return 1;
        } finally { Registry.CurrentUser.DeleteSubKey(key,false); }
    }
}
