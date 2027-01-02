import { Component } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { loadPreferences } from './bridge.ts'
import './style.css'

class ErrorBoundary extends Component {
  state = { failed: false, recover: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (this.state.failed) return <section className="blank"><strong>无法显示这份记录</strong>
      <p>可以重试，或从示例会话切换到另一份记录。</p>
      <div className="row">
        <button className="btn" onClick={() => location.reload()}>重新载入</button>
        <button className="btn primary" onClick={() => this.setState({ failed: false, recover: true })}>打开示例会话</button>
      </div></section>
    return <App recover={this.state.recover} />
  }
}
declare const ATLAS_VERSION: string
declare const ATLAS_PANEL: boolean
function mount() {
  const root = createRoot(document.getElementById('root')!)
  window.atlasMounted = () => root.unmount()
  root.render(<ErrorBoundary />)
}
if (window.atlasMounted) window.atlasNext = { version: ATLAS_VERSION, mount }
else {
  // Start the host handshake before React's first render. The first read
  // shares the connection and handles connection errors in the panel.
  if (ATLAS_PANEL) void import('./panel.ts').then(m => m.connect()).catch(() => {})
  void loadPreferences().catch(() => undefined).then(mount)
}
