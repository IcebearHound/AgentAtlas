import { ArrowUpRight, ChevronRight, FileSearch, GitFork } from 'lucide-react'
import type { Citation } from '../core/routeMap.ts'
import type { Reading } from '../core/topicReadings.ts'
import type { Reference } from '../core/directionFacts.ts'
import { shortDate } from './shared.tsx'

type Inspect = (source:Reference)=>void
export function ReadingLines({ reading:r, inspect, method, compact }: {
  reading: Reading; inspect:Inspect; method?:(id:string)=>void; compact?:boolean
}) {
  const line = (label:string, c:Citation, kind:string, pick?:()=>void) => <>
    <dt className={kind}>{label}</dt>
    <dd className={kind}>
      <button onClick={pick || (()=>inspect(c.source))} title={pick?'定位具体方案':'核对原文'}>
        {c.text}{pick ? <GitFork size={14}/> : <ArrowUpRight size={13}/>}
      </button>
      {!pick && c.source.time && kind!=='question' && <time>{shortDate(c.source.time)}</time>}
    </dd>
  </>
  return <dl className="topic-reading">
    {r.side && <><dt>侧聊</dt><dd>{r.side}</dd></>}
    {!compact && r.problem && line(r.problem.label==='用户反馈' ? '原问题' : r.problem.label,r.problem,'question')}
    {!compact && r.alternative && line(r.alternative.label,r.alternative,'previous')}
    {!compact && r.approach && line(r.approach.label,r.approach,'approach',method && (()=>method(r.approach!.method)))}
    {r.result ? line(r.result.label,r.result,'observed') : r.expected && line('预期',r.expected,'question')}
    {r.boundary && line(r.boundary.label==='用户反馈' && r.result ? '后续反馈' : r.boundary.label, r.boundary,'limit')}
  </dl>
}

// A diagnosis may be useful even when nobody proposed an implementation.
// Keep it accessible, but don't count it as a route or assert adoption.
export function Findings({ notes, inspect, conversation }: {notes:Reading[];inspect:Inspect;conversation:()=>void}) {
  return <section className="topic-findings">
    <header><FileSearch size={19}/><h2>已有发现与待确认事项</h2></header>
    {notes.map(r=><article key={r.id}>
      <h3>{r.title}</h3>
      <ReadingLines reading={r} compact inspect={inspect}/>
    </article>)}
    <button onClick={conversation}>在对话树查看原文<ChevronRight size={14}/></button>
  </section>
}
