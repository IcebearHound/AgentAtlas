import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ChevronFirst, ChevronLast, ChevronsRight, Circle, Clock3, ListOrdered, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { brief, type Entry } from '../core/types.ts'
import { ACTIONS, clock, formatTime } from './shared.tsx'
import { useBounds } from './Canvas.tsx'

export function useReplay(entries: Entry[], identity: string, blocked = false) {
  const [cursor, setCursor] = useState<number | null>(null)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [timed, byTime] = useState(false)
  const [scale, setScale] = useState(10)
  const times = useMemo(() => {
    const start = entries[0]?.time
    if (start == null || !entries.every((e,i) => e.time != null && (!i || e.time >= entries[i-1].time!))) return
    const relative = entries.map(e => e.time! - start)
    return relative.at(-1)! > 0 ? relative : undefined
  }, [entries])
  const timeMode = !!times && timed
  const max = entries.length - 1
  const index = Math.max(0, Math.min(cursor ?? max, max))
  const visible = useMemo(() => cursor == null ? entries : entries.slice(0, index + 1), [entries, index, cursor])
  const jump = (i: number | null) => { play(false); setCursor(i == null ? null : Math.max(0, Math.min(max, i))) }
  const toggle = () => {
    if (playing) { play(false); return }
    if (index >= max) setCursor(0)
    play(true)
  }
  useEffect(() => { jump(null); byTime(false) }, [identity])
  useEffect(() => { if (blocked) play(false) }, [blocked])
  useEffect(() => {
    const pause = () => play(false)
    window.addEventListener('atlas:dialog', pause)
    return () => window.removeEventListener('atlas:dialog', pause)
  }, [])
  useEffect(() => {
    if (!playing || blocked) return
    if (index >= max) { play(false); return }
    const delay = timeMode ? Math.min((times[index+1] - times[index]) / scale, 2147483647) : 1250 / speed
    const timer = setTimeout(() => { setCursor(index + 1) }, delay)
    return () => clearTimeout(timer)
  }, [playing, index, speed, max, scale, timeMode, times, blocked])
  return { index, visible, current: entries[index], playing, toggle, jump, speed, setSpeed, replaying: cursor != null,
    times, timeMode, byTime, scale, setScale }
}
export type Player = ReturnType<typeof useReplay>
export function Replay({ entries, player, follow, live, onWatch, away }: {
  entries: Entry[]; player: Player; follow: boolean; live: boolean; away: boolean; onWatch: () => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const { ref, size } = useBounds()
  const { index, playing, jump, toggle, current, speed, setSpeed, replaying, times, timeMode, byTime, scale, setScale } = player
  const max = entries.length - 1
  const stamp = (i: number) => times ? clock(times[i]) : String(i + 1)
  const value = (i: number) => timeMode ? times![i] : i
  const position = (i: number) => (max > 0 ? value(i) / value(max) : 1) * 100
  const atValue = (value: number) => {
    if (!timeMode) return Math.round(value)
    let lo = 0, hi = max
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (times![mid] <= value) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const rates = [1, 5, 10, 30, 60, 120]
  const ticks = useMemo(() => {
    const marks: { entry: Entry; i: number }[] = []
    for (let i = 1; i < max; i++) {
      const last = marks.at(-1)
      const close = last && (position(i) - position(last.i)) * size.width / 100 < 12
      if (!close) marks.push({ entry: entries[i], i })
      else if (entries[i].result === 'error' && last.entry.result !== 'error') {
        marks[marks.length-1] = { entry: entries[i], i }
      }
    }
    return marks
  }, [entries, max, size.width, timeMode, times])
  if (!current) return null
  return <div className="replay" role="group" aria-label="探索回放">
    <div className="replay-controls">
      <button className="icon first" title="回到开头" aria-label="回到开头" disabled={index <= 0} onClick={() => jump(0)}><ChevronFirst /></button>
      <button className="icon" title="上一事件（←）" aria-label="上一事件" disabled={index <= 0} onClick={() => jump(index - 1)}><SkipBack fill="currentColor" /></button>
      <button className="play" title={playing ? '暂停回放' : '开始回放'} aria-label={playing ? '暂停回放' : '开始回放'} disabled={max < 1} onClick={toggle}>
        {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button>
      <button className="icon" title="下一事件（→）" aria-label="下一事件" disabled={index >= max} onClick={() => jump(index + 1)}><SkipForward fill="currentColor" /></button>
      <button className="icon last" title="最后事件" aria-label="最后事件" disabled={index >= max} onClick={() => jump(max)}><ChevronLast /></button>
    </div>
    <div className="track">
      <div className="track-label">
        <strong>{replaying ? playing ? '正在回放' : index === max ? '回放结束' : '回放暂停' : '探索回放'}</strong>
        <span className="track-time">{stamp(index)} <i>/</i> {stamp(max)}</span>
        {times && <button className="axis" aria-label={timeMode ? '切换至事件轴' : '切换至时间轴'}
          title={timeMode ? '按记录时间播放，点击切回等距事件' : '逐条播放，点击按实际时间分布'} onClick={() => byTime(!timeMode)}>
          {timeMode ? <Clock3 size={12} /> : <ListOrdered size={12} />}{timeMode ? '时间' : '事件'}</button>}
        <small title={current.title}>{replaying ? brief(current.title, 36) : `${entries.length} 条事件`}</small>
      </div>
      <div className="track-line" ref={ref} style={{ '--played': position(index) + '%' } as CSSProperties}>
        <div className="played" />
        {ticks.map(({ entry, i }) => <i key={entry.id} className={`marker ${entry.result === 'error' ? 'error' : i <= index ? 'seen' : ''}`} style={{ left: position(i) + '%' }} />)}
        <input type="range" min="0" max={Math.max(0, value(max))} step="1" value={value(index)} disabled={max < 1} aria-label="回放进度"
          aria-valuetext={`第 ${index + 1} 条，${current.title}`} onChange={e => jump(atValue(Number(e.target.value)))}
          onKeyDown={e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault(); jump(index + (e.key === 'ArrowRight' ? 1 : -1))
          } }}
          onPointerMove={e => { const box = e.currentTarget.getBoundingClientRect(); setHover(atValue(value(max) * (e.clientX - box.left) / box.width)) }}
          onPointerLeave={() => setHover(null)} />
        {hover != null && entries[hover] && <div className="track-tip" style={{ left: `clamp(102px, ${position(hover)}%, 100% - 102px)` }}>
          <span>{formatTime(entries[hover].time)} · {ACTIONS[entries[hover].kind][0]}</span>
          {brief(entries[hover].title, 40)}</div>}
      </div>
    </div>
    <button className="speed" title={timeMode ? '按记录时间播放 · 切换倍速' : '每 1.25 秒一条事件 · 切换倍速'} aria-label="播放速度"
      onClick={() => timeMode ? setScale(rates[(rates.indexOf(scale)+1) % rates.length]) : setSpeed(speed === 4 ? .5 : speed * 2)}>{timeMode ? scale : speed}×</button>
    {replaying ? <button className="back-live" onClick={() => jump(null)}><ChevronsRight size={15} />回到最新</button> :
      live && <button className={`back-live ${follow ? 'watching' : ''}`} onClick={onWatch}
        title={away ? '定位到最新节点' : follow ? '暂停读取新增记录' : '恢复读取新增记录'}>
        {away ? <ChevronsRight size={15} /> : <Circle fill="currentColor" size={7} />}{away ? '定位最新' : follow ? '跟随最新' : '已暂停'}</button>}
  </div>
}
