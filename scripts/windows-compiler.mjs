import { execFileSync } from 'node:child_process'
import { join, normalize } from 'node:path'

// The Windows in-box .NET Framework compiler supports C# 5, no Visual Studio required.
export function compile(output, sources, options) {
  const fx = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
  const refs = ['System','System.Core','System.Xml','System.Xaml','System.Drawing','System.Windows.Forms',
    'System.IO.Compression','Microsoft.CSharp','WPF/PresentationCore','WPF/PresentationFramework','WPF/WindowsBase']
  execFileSync(join(fx,'csc.exe'), ['/nologo','/noconfig','/platform:x64','/codepage:65001','/optimize+',
    '/out:' + normalize(output), ...refs.map(r => '/reference:' + join(fx,r+'.dll')),
    ...options.map(o => o.replaceAll(/(?!^)\//g,'\\')), ...sources.map(normalize)],
  { windowsHide:true, stdio:'inherit' })
}
