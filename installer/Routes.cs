using System;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace Atlas {
    // Draw only the moving lights each frame. The expensive refraction and
    // Gaussian blur are cached and never applied to the controls or the moving paths.
    internal sealed class Routes : FrameworkElement {
        readonly Stopwatch time = new Stopwatch();
        readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(33) };
        readonly TranslateTransform drift = new TranslateTransform();
        readonly RadialGradientBrush rim = new RadialGradientBrush(Color.FromArgb(240,255,255,255),Colors.Transparent) {
            MappingMode=BrushMappingMode.Absolute, RadiusX=145, RadiusY=145
        };
        readonly Brush blue = Light(140,170,255), pink = Light(255,154,170), violet = Light(198,140,255);
        readonly Point[] flecks = new Point[64];
        readonly Grid backdrop, glass;
        readonly Border glint;
        double targetX, targetY;
        bool removal;
        Grid farewellPane;
        public bool Enabled { get; private set; }
        public bool Playing { get { return timer.IsEnabled; } }

        static Brush Light(byte r, byte g, byte b) {
            var brush = new RadialGradientBrush(Color.FromRgb(r,g,b),Color.FromArgb(0,r,g,b));
            brush.Freeze();
            return brush;
        }

        public Routes(Grid background, Grid panel, Border highlight) {
            Width = 1000; Height = 640;
            backdrop = background;
            glass = panel;
            glint = highlight;
            glint.BorderBrush = rim;
            glint.Opacity = 0;
            var rng = new Random(21);
            for (int i=0; i<flecks.Length; ++i) flecks[i] = new Point(rng.Next(1000),rng.Next(640));
            AddScene("atlas.png");
            timer.Tick += delegate {
                drift.X += (targetX - drift.X)*.10;
                drift.Y += (targetY - drift.Y)*.10;
                InvalidateVisual();
            };
        }

        Grid AddScene(string name) {
            var picture = new BitmapImage();
            using (var source = Program.Resource(name)) {
                picture.BeginInit();
                picture.CacheOption = BitmapCacheOption.OnLoad;
                picture.StreamSource = source;
                picture.EndInit();
                picture.Freeze();
            }
            var poster = new Image { Source=picture, Width=1014, Height=654, Stretch=Stretch.UniformToFill,
                RenderTransform=drift, HorizontalAlignment=HorizontalAlignment.Left, VerticalAlignment=VerticalAlignment.Top,
                Margin=new Thickness(-7,-7,-7,-7) };
            backdrop.Children.Add(poster);
            var pane = new Grid { Width=522, Height=548, CacheMode=new BitmapCache() };
            for (int i=0;i<2;i++) {
                var layer = new Canvas();
                if (i==1) layer.Clip = new RectangleGeometry(new Rect(3,3,516,542),26,26);
                var image = new Image { Source=picture, Width=1014, Height=654, Stretch=Stretch.UniformToFill,
                    RenderTransform=new ScaleTransform(i==0 ? .958 : 1.043,i==0 ? .958 : 1.043,716,340),
                    Effect=new BlurEffect { Radius=i==0 ? 5 : 19, KernelType=KernelType.Gaussian } };
                Canvas.SetLeft(image,-453);
                Canvas.SetTop(image,-67);
                layer.Children.Add(image);
                pane.Children.Add(layer);
            }
            glass.Children.Add(pane);
            return pane;
        }

        public void Scene(bool farewell) {
            if (removal == farewell) return;
            if (farewellPane == null) farewellPane = AddScene("retreat.png");
            removal = farewell;
            foreach (UIElement layer in new []{backdrop.Children[1],farewellPane}) {
                layer.Opacity = farewell ? 1 : 0;
                layer.BeginAnimation(OpacityProperty, Enabled ?
                    new DoubleAnimation(farewell ? 0 : 1,layer.Opacity,TimeSpan.FromMilliseconds(450)) { FillBehavior=FillBehavior.Stop } : null);
            }
        }

        public void Motion(bool enabled, bool active) {
            Enabled = enabled;
            if (enabled && active) { time.Start(); timer.Start(); }
            else {
                time.Stop(); timer.Stop(); glint.Opacity=0;
                drift.X = drift.Y = targetX = targetY = 0;
            }
            InvalidateVisual();
        }

        public void Pointer(Point p) {
            if (!Playing) return;
            targetX=(500-p.X)/96;
            targetY=(320-p.Y)/90;
            rim.Center = rim.GradientOrigin = new Point(p.X-446,p.Y-60);
            glint.Opacity = 1;
        }
        public void Leave() { targetX=targetY=0; glint.Opacity=0; }

        // Cubic tracks in the original 1536 x 1024 artwork's coordinate system.
        // Sampling by arc length keeps the tracing speed steady through a fork.
        static readonly PathGeometry[] tracks = {
            Track("M-10,609 C130,641 298,732 438,751 C542,771 604,758 641,732 C681,716 731,687 810,659"),
            Track("M-15,885 C69,856 149,818 237,805 C369,785 458,788 571,824 S722,897 834,900"),
            Track("M-8,649 C162,657 316,733 438,751 C554,769 581,779 629,817 S750,862 875,870"),
            Track("M154,582 C136,528 237,419 316,288 Q348,238 390,280 L548,550 Q580,614 516,631"),
            Track("M-5,514 Q81,540 151,578"),
        };
        static PathGeometry Track(string path) {
            var line = PathGeometry.CreateFromGeometry(Geometry.Parse(path));
            line.Freeze();
            return line;
        }

        void Trace(DrawingContext dc, PathGeometry line, double phase, Brush glow) {
            double distance = phase % 1;
            if (removal) distance=1-distance;
            Point head, tangent;
            line.GetPointAtFractionLength(distance,out head,out tangent);
            dc.PushOpacity(Math.Min(1, Math.Min(distance,1-distance)*10));
            for (int i=1;i<=10;i++) {
                Point trail;
                line.GetPointAtFractionLength(Math.Max(0,Math.Min(1,distance+(removal ? i : -i)*.005)),out trail,out tangent);
                double size=(11-i)*.68;
                dc.DrawEllipse(glow,null,trail,size,size);
            }
            dc.DrawEllipse(glow,null,head,21,21);
            dc.DrawEllipse(Brushes.White,null,head,3.3,3.3);
            dc.Pop();
        }

        protected override void OnRender(DrawingContext dc) {
            if (!Enabled) return;
            double t=time.Elapsed.TotalSeconds;
            dc.PushTransform(drift);
            dc.PushTransform(new MatrixTransform(.66015625,0,0,.66015625,-7,-7));
            var glow=removal ? pink : blue;
            for (int i=0;i<tracks.Length;i++) Trace(dc,tracks[i],t/(4.7+i*.72)+.135+i*.24,glow);
            // A pulse reaches the two child nodes after the parent lights up.
            for (int i=0;i<3;i++) {
                double pulse=.5+.5*Math.Cos(t*2.1-(i==0 ? 0 : 1.6));
                var center=i==0 ? new Point(359,369) : new Point(i==1 ? 259 : 461,538);
                dc.PushOpacity(.28+.29*pulse);
                dc.DrawEllipse(glow,null,center,65+30*pulse,65+30*pulse);
                dc.DrawEllipse(Brushes.White,null,center,29,29);
                dc.Pop();
            }
            dc.Pop();
            dc.Pop();
            // A fine dotted field echoes the route canvas in the workbench.
            for (int i=0;i<flecks.Length;i++) {
                var f=flecks[i];
                double y=(f.Y+645-t*(3+i%7)%645)%645;
                double x=f.X+Math.Sin(t*.38+i)*11;
                if (x>445 && x<970 && y>57 && y<610) continue;
                if (x>80 && x<395 && y>145 && y<405) continue;
                double lum=.48+.46*Math.Cos(i*11+t*(1+i%3*.6));
                dc.PushOpacity(lum*.65);
                double radius=.55+.17*(i%5);
                dc.DrawEllipse(removal ? pink : violet,null,new Point(x,y),radius*4,radius*4);
                dc.DrawEllipse(Brushes.White,null,new Point(x,y),radius,radius);
                dc.Pop();
            }
        }
    }
}
