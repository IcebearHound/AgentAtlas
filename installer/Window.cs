using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using Path = System.Windows.Shapes.Path;
using Forms = System.Windows.Forms;
using IO = System.IO.Path;

namespace Atlas {
    internal sealed class SetupWindow : Window {
        readonly Installation model;
        readonly FrameworkElement view;
        readonly bool standalone;
        readonly Routes routes;
        readonly Button go, back;
        readonly TextBox location;
        readonly CheckBox panel, desktop, pluginOnly, removePanel, preference;
        bool savedPanel, savedShortcut;
        readonly TranslateTransform nudge = new TranslateTransform();
        readonly Action<string> open;
        bool busy, valid, removing, reviewing, finished;
        internal T Get<T>(string name) where T:FrameworkElement { return (T)view.FindName(name); }
        Button Btn(string name) { return Get<Button>(name); }
        TextBlock Label(string name) { return Get<TextBlock>(name); }
        void ShowPart(string name, bool show) { Get<FrameworkElement>(name).Visibility = show ? Visibility.Visible : Visibility.Collapsed; }
        static Brush Color(string value) { return (Brush)new BrushConverter().ConvertFromString(value); }
        internal Routes Lights { get { return routes; } }

        internal SetupWindow(Installation installation, bool remove) : this(installation,remove,
            exe=>System.Diagnostics.Process.Start(Program.Hidden(exe,""))) {}
        internal SetupWindow(Installation installation, bool remove, Action<string> launch) {
            model = installation;
            open = launch;
            standalone = remove;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Rect work = SystemParameters.WorkArea;
            double scale = Math.Min(1,Math.Min((work.Width-24)/1000,(work.Height-24)/640));
            Width=1000*scale; Height=640*scale;
            using (var source=Program.Resource("Window.xaml")) Content = view = (FrameworkElement)XamlReader.Load(source);
            routes = new Routes(Get<Grid>("Backdrop"),Get<Grid>("Glass"),Get<Border>("Glint"));
            Get<Canvas>("Network").Children.Add(routes);
            go=Btn("Go"); back=Btn("Back");
            panel=Get<CheckBox>("Panel"); desktop=Get<CheckBox>("Desktop");
            pluginOnly=Get<CheckBox>("PluginOnly");
            removePanel=Get<CheckBox>("RemovePanel"); preference=Get<CheckBox>("RemovePreference");
            location=Get<TextBox>("Location");
            foreach (string name in new[]{"Handle","TitleBar"}) Get<Border>(name).MouseLeftButtonDown += delegate { DragMove(); };
            Btn("Minimize").Click += delegate { WindowState = WindowState.Minimized; };
            Btn("Close").Click += delegate { Close(); };
            Closing += (s,e)=> { e.Cancel = busy; };
            Closed += delegate { routes.Motion(false,false); };
            MouseMove += (s,e)=> routes.Pointer(e.GetPosition(Get<Grid>("Root")));
            MouseLeave += delegate { routes.Leave(); };
            Activated += delegate { Motion(routes.Enabled); };
            Deactivated += delegate { routes.Motion(routes.Enabled,false); };
            StateChanged += delegate { Motion(routes.Enabled); };
            Btn("Motion").Click += delegate { Motion(!routes.Enabled); };
            Motion(SystemParameters.ClientAreaAnimation && !SystemParameters.HighContrast);
            Get<Path>("Arrow").RenderTransform=nudge;
            go.MouseEnter += delegate { Arrow(5); };
            go.MouseLeave += delegate { Arrow(0); };
            KeyDown += (s,e)=> { if (e.Key==Key.Escape && !busy) Back(); };
            back.Click += delegate { Back(); };
            go.Click += async delegate { await Submit(); };
            Btn("Uninstall").Click += delegate { Removal(false); };
            Btn("All").Click += delegate {
                bool choose = (removePanel.IsEnabled && removePanel.IsChecked!=true) || (preference.IsEnabled && preference.IsChecked!=true);
                removePanel.IsChecked = removePanel.IsEnabled && choose;
                preference.IsChecked = preference.IsEnabled && choose;
                Selected();
            };
            removePanel.Click += delegate { Selected(); };
            preference.Click += delegate { Selected(); };
            foreach (var toggle in new[]{panel,desktop,pluginOnly,removePanel,preference}) {
                toggle.Click += delegate {
                    if (!routes.Playing) return;
                    var knob=(FrameworkElement)toggle.Template.FindName("knob",toggle);
                    if (knob == null) return;
                    var move=new TranslateTransform();
                    knob.RenderTransform=move;
                    move.BeginAnimation(TranslateTransform.XProperty,new DoubleAnimation(toggle.IsChecked==true ? -20 : 20,
                        0,TimeSpan.FromMilliseconds(190)) { EasingFunction=new CubicEase { EasingMode=EasingMode.EaseOut } });
                };
            }
            if (standalone) {
                if (!model.CanRemove) throw new IOException("未找到可卸载的 AgentAtlas 程序或面板。");
                Removal(false);
                return;
            }
            Label("Version").Text="v"+Build.Version;
            Label("RemoveLabel").Text=model.Installed ? "卸载应用" : "清理数据";
            ShowPart("Uninstall",model.CanRemove);
            desktop.IsChecked=model.Shortcut;
            bool independent=model.Independent;
            panel.IsEnabled=!independent;
            panel.IsChecked=!independent;
            pluginOnly.IsEnabled=!independent;
            pluginOnly.IsChecked=!independent && !model.Installed && model.Managed && model.PluginOnly;
            pluginOnly.Click += delegate { SwitchMode(); Validate(); };
            Label("PluginPath").Text=model.Panel;
            Label("PluginPath").ToolTip=model.Panel;
            Label("PluginNote").Text=model.Installed ? "将移除已安装的桌面应用和快捷方式，保留个人数据。" :
                "只安装对话面板及其运行时，不创建桌面或开始菜单快捷方式。";
            SwitchMode();
            Label("PanelLabel").Text=independent ? "Codex 面板已单独安装" : model.Managed ? "同步更新 Codex 对话面板" : "安装 Codex 对话面板";
            panel.ToolTip=model.Panel + (model.Managed ? "" : "\n面板使用独立运行时，可单独保留。");
            location.Text=model.Current ?? model.Default;
            location.TextChanged += delegate { Validate(); };
            location.IsKeyboardFocusWithinChanged += delegate { Outline(); };
            panel.Click += delegate { Validate(); };
            ShowPart("Personal",!Installation.Same(model.Personal,model.Default));
            Btn("Personal").ToolTip=model.Personal;
            Btn("Personal").Click += delegate { location.Text=model.Personal; Validate(); };
            Btn("Reset").ToolTip=model.Default;
            Btn("Reset").Click += delegate { location.Text=model.Default; Validate(); };
            Btn("Browse").Click += delegate { Browse(); };
            InstallPage();
        }

        void Motion(bool enabled) {
            routes.Motion(enabled,IsActive && WindowState!=WindowState.Minimized);
            Get<Path>("MotionIcon").Data=Geometry.Parse(enabled ? "M2,1 V13 M10,1 V13" : "M1,1 L11,7 L1,13Z");
            string label=enabled ? "暂停动态效果" : "开启动效";
            Btn("Motion").ToolTip=label;
            AutomationProperties.SetName(Btn("Motion"),label);
        }
        void Arrow(double x) {
            nudge.BeginAnimation(TranslateTransform.XProperty,routes.Enabled ? new DoubleAnimation(x,TimeSpan.FromMilliseconds(145)) : null);
        }
        void Enter() {
            if (!routes.Playing) return;
            var part=Get<Canvas>("Form");
            var move=new TranslateTransform();
            part.RenderTransform=move;
            move.BeginAnimation(TranslateTransform.YProperty,new DoubleAnimation(14,0,TimeSpan.FromMilliseconds(370)){
                EasingFunction=new CubicEase { EasingMode=EasingMode.EaseOut }
            });
            part.BeginAnimation(OpacityProperty,new DoubleAnimation(.18,1,TimeSpan.FromMilliseconds(275)));
        }
        void Browse() {
            using (var dialog=new Forms.FolderBrowserDialog()) {
                dialog.Description="选择安装位置。已有文件的目录会自动添加 AgentAtlas 子目录。";
                string parent=IO.GetDirectoryName(model.Default);
                dialog.SelectedPath=Directory.Exists(location.Text) ? location.Text :
                    Directory.Exists(parent) ? parent : IO.GetPathRoot(parent);
                if (dialog.ShowDialog()!=Forms.DialogResult.OK) return;
                try {
                    string dir=dialog.SelectedPath;
                    location.Text=!Installation.Same(dir,model.Current) && (dir.Length==3 || Installation.Same(dir,parent) ||
                        Directory.EnumerateFileSystemEntries(dir).Any())
                        ? IO.Combine(dir,"AgentAtlas") : dir;
                    Validate();
                } catch (Exception e) { Error(e.Message); }
            }
        }
        void Error(string message) {
            var label=Label("Error");
            label.Text=message;
            label.ToolTip=string.IsNullOrEmpty(message) ? null : message;
        }
        void Outline() {
            Get<Border>("Outline").BorderBrush=Color(!valid ? "#FFA48D" : location.IsKeyboardFocusWithin ? "#D4D0FF" : "#92C6BBFF");
        }
        bool Only { get { return pluginOnly.IsChecked==true; } }
        void SwitchMode() {
            ShowPart("AppLocation",!Only); ShowPart("PluginLocation",Only);
            if (Only) {
                savedPanel=panel.IsChecked==true; savedShortcut=desktop.IsChecked==true;
                panel.IsChecked=true; desktop.IsChecked=false;
            } else if (!desktop.IsEnabled) {
                panel.IsChecked=savedPanel; desktop.IsChecked=savedShortcut;
            }
            desktop.IsEnabled=!Only;
            panel.IsEnabled=!Only && !model.Independent;
        }
        void Caption(string text) {
            Label("Action").Text=text;
            AutomationProperties.SetName(go,text);
        }
        void Validate() {
            Error("");
            Caption(Only ? (model.Installed ? "移除桌面版并安装插件" : "仅安装插件") : model.Installed ? "重新安装并打开" : "安装并打开");
            Label("PanelNote").Text=model.Independent ? "本次安装不会改动已有面板" :
                panel.IsChecked==true ? "请先完全退出 Codex，安装时自动固定到「＋」菜单" : "只安装工作台，不改动 Codex";
            location.ToolTip=location.Text;
            var space=Label("Space");
            try { space.Text=Only ? model.ValidatePlugin() : model.Validate(location.Text,panel.IsChecked==true); valid=true; }
            catch (Exception ex) { space.Text=ex.Message; valid=false; }
            space.ToolTip=space.Text;
            space.Foreground=Color(valid ? "#E7E5FF" : "#FFD1BB");
            Outline();
            go.IsEnabled=valid && !busy;
            ShowPart("Glow",valid);
        }
        void InstallPage() {
            removing=reviewing=false;
            routes.Scene(false);
            Title=Label("Heading").Text="安装 AgentAtlas";
            ShowPart("InstallPage",true); ShowPart("RemovePage",false); ShowPart("Back",false);
            back.IsDefault=false; go.IsDefault=true;
            go.Background=(Brush)view.FindResource("Primary");
            go.Foreground=Color("#1F1442");
            Validate();
            Enter();
        }
        long PanelBytes() {
            return new[]{ IO.Combine(model.Panel,"agentatlas-mcp.cjs"),IO.Combine(model.Runtime,"node.exe"),IO.Combine(model.Runtime,"NODE-LICENSE.txt") }
                .Where(File.Exists).Sum(f=>new FileInfo(f).Length);
        }
        void Removal(bool review) {
            removing=true;
            reviewing=review;
            routes.Scene(true);
            Error("");
            Title=Label("Heading").Text=review ? "核对移除内容" : model.Installed ? "卸载 AgentAtlas" : "清理本地数据";
            ShowPart("InstallPage",false); ShowPart("RemovePage",true); ShowPart("Back",true);
            ShowPart("Choices",!review); ShowPart("Review",review); ShowPart("Glow",false);
            Label("InstalledAt").Text=model.Installed ? "v"+model.Version+"     ·     "+model.Current : "桌面程序未安装，可以单独清理保留的内容。";
            Label("InstalledAt").ToolTip=model.Current;
            Label("Also").Text=model.Installed ? "同时移除以下内容" : "选择要移除的内容";
            removePanel.IsEnabled=model.Managed; preference.IsEnabled=model.HasPreference;
            Label("PanelSize").Text=model.Managed ? "运行时和 MCP 注册  ·  "+Installation.Units(PanelBytes()) :
                model.Independent ? "独立安装的面板不受影响" : "未安装";
            Label("PreferenceNote").Text=model.HasPreference ? "恢复默认的自动检查更新" : "已使用默认设置";
            removePanel.ToolTip=model.Panel;
            preference.ToolTip=model.Preference;
            Btn("All").IsEnabled=model.Managed || model.HasPreference;
            go.IsDefault=false; back.IsDefault=true;
            back.Content=review || !standalone ? "返回" : "取消";
            go.Background=(Brush)view.FindResource("Danger");
            go.Foreground=Color("#421B34");
            Selected();
            if (review) {
                Label("Summary").Text=(model.Installed ? "桌面程序、开始菜单与桌面快捷方式\n"+model.Current+"\n\n" : "")
                    + (removePanel.IsChecked==true ? "注销 agentatlas MCP，并移除面板和运行时\n"+IO.Combine(model.Panel,"agentatlas-mcp.cjs")+"\n"+model.Runtime+"\n\n" : "")
                    + (preference.IsChecked==true ? "移除更新偏好\n"+model.Preference : "");
            }
            Enter();
        }
        void Selected() {
            bool extra=removePanel.IsChecked==true || preference.IsChecked==true;
            bool all=(!removePanel.IsEnabled || removePanel.IsChecked==true) && (!preference.IsEnabled || preference.IsChecked==true);
            Btn("All").Content=all && extra ? "取消全选" : "全选";
            Label("Keep").Text=(reviewing ? "确认后将移除以上内容。" : extra ? "下一步可核对所选内容的路径。" : model.Installed ?
                "仅移除桌面程序和快捷方式。" : "未勾选的内容会保留。")+"\nCodex 会话、本地复盘和个人笔记始终保留。";
            Caption(reviewing ? (model.Installed ? "确认卸载" : "确认清理") : "核对移除内容");
            go.IsEnabled=model.Installed || extra;
        }
        void Back() {
            if (busy) return;
            if (reviewing) Removal(false);
            else if (removing && !standalone && !finished) InstallPage();
            else Close();
        }
        void Lock(bool locked) {
            busy=locked;
            Btn("Close").IsEnabled=go.IsEnabled=back.IsEnabled=!locked;
            Get<Canvas>("InstallPage").IsEnabled=Get<Canvas>("RemovePage").IsEnabled=!locked;
            ShowPart("Progress",locked); ShowPart("Arrow",!locked);
            if (locked) Get<Border>("Fill").Width=0;
        }
        internal async Task Submit() {
            if (busy || !go.IsEnabled) return;
            if (finished) { Close(); return; }
            if (removing && !reviewing) { Removal(true); return; }
            bool uninstall=removing;
            string path=Only ? null : location.Text;
            bool shortcut=desktop.IsChecked==true, connect=panel.IsChecked==true;
            bool dropPanel=removePanel.IsChecked==true, reset=preference.IsChecked==true;
            Error("");
            Lock(true);
            Action<int,string> report=(percent,text)=> Dispatcher.InvokeAsync(delegate {
                if (!busy) return;
                Caption(text+"   "+percent+"%");
                Get<Border>("Fill").Width=Math.Max(0,go.ActualWidth-26)*percent/100;
            });
            try {
                await Task.Run(delegate {
                    if (uninstall) model.Remove(dropPanel,reset,report);
                    else model.Install(path,shortcut,connect,report);
                });
            } catch (Exception ex) {
                Lock(false);
                if (uninstall) Selected(); else InstallPage();
                Error(ex is UnauthorizedAccessException ? "没有写入权限，请选择当前用户可写的目录。" :
                    ex is IOException && ((ex.HResult & 65535)==32 || (ex.HResult & 65535)==33) ?
                    "程序正在使用中。请退出 AgentAtlas 和 Codex，再重试。" : ex.Message);
                return;
            }
            Lock(false);
            finished=true; reviewing=false;
            ShowPart("InstallPage",false); ShowPart("RemovePage",false); ShowPart("Back",false); ShowPart("Outcome",true);
            Title=Label("Heading").Text=uninstall ? (model.Installed ? "卸载完成" : "清理完成") : "安装完成";
            Label("Result").Text=uninstall ? "已移除所选内容。\n你的会话、复盘和笔记仍在原处。" :
                (Only ? "已安装 Codex 插件。\n" : "正在打开 AgentAtlas 桌面应用。\n")+
                (connect ? model.PanelMessage : "从开始菜单即可再次打开工作台。");
            if (!uninstall && !Only) {
                try { open(IO.Combine(Installation.Folder(path),"AgentAtlas.exe")); }
                catch (Exception ex) { Label("Result").Text="请从开始菜单打开 AgentAtlas。"; Error(ex.Message); }
            }
            back.IsDefault=false; go.IsDefault=true; go.Background=(Brush)view.FindResource("Primary");
            Caption("完成");
            Enter();
        }
    }
}
