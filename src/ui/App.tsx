import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, ChevronsRight, CircleAlert, Compass, Download, Ellipsis, FileJson, FolderClosed, GitCompareArrows, History, ListFilter, LoaderCircle, LocateFixed, MessageSquareText, Network, PanelRightClose, PanelRightOpen, Search, Settings2, Upload, Workflow, X } from 'lucide-react'
import { buildAtlas } from '../core/tree.ts'
import { associate, forgetTerm, linkableChecks, marksFor, withMark } from '../core/frontier.ts'
import { NO_TERMS, type ProjectTerm } from '../core/terms.ts'
import { demoMarks, demo as sampleTrace } from '../core/demo.ts'
import { projectHandle, type Branch, type CheckLinks, type Entry, type LinkEdits, type Mark, type Marks, type NodeStatus, type Session } from '../core/types.ts'
import { caption, desktop, extension, panel, recall, remember, standalone } from './bridge.ts'
import { AppButton, canJump, CodexButton, useDesktop } from './Desktop.tsx'
import { useSource } from './useSource.ts'
import { useDirections } from './useDirections.ts'
import { SideEvidence, SideScope } from './SideChats.tsx'
import { Directions, RouteExport, type RouteProps } from './Directions.tsx'
import { useProjection } from './useProjection.ts'
import type { RoutePosition } from './RouteTree.tsx'
import { unreadRoutes, type RouteReads } from '../core/routeReads.ts'
import { Solutions } from './Solutions.tsx'
import type { Reference } from '../core/directionFacts.ts'
import { GitFork, ListTree } from 'lucide-react'
import { Blank, Brand, size, type Detail, type DialogType, type View } from './shared.tsx'
import { Replay, useReplay } from './Replay.tsx'
import { Tree } from './Tree.tsx'
import { ExecutionView, type ExecutionPosition } from './Execution.tsx'
import type { ViewMemory } from './Canvas.tsx'
import { SelectionMenu } from './SelectionMenu.tsx'
import { Inspector } from './Evidence.tsx'
import { Project, SegmentPicker, SessionPicker, type ProjectPosition } from './Sessions.tsx'
import { Journal } from './Journal.tsx'
import { FailureReview } from './FailureReview.tsx'
import { BranchNotes, NoteEditor, type Notes } from './BranchNotes.tsx'
import { CheckDialog, Knowledge } from './Knowledge.tsx'
import { KnowledgeGoals, KnowledgeNav } from './KnowledgeGoals.tsx'
import { knowledgeReport } from '../core/knowledge.ts'
import { MessageTree, type ChatMemory } from './Conversation.tsx'
import { conversation, conversationReport } from '../core/conversation.ts'
import { Terms } from './Terms.tsx'
import { Compare, Export, FilterMenu, FindDialog, RelationDialog, Revisit } from './Dialogs.tsx'
import { Guide, Preferences, useUpdates, type Settings } from './Settings.tsx'

declare const ATLAS_VERSION: string
const defaultSettings: Settings = { theme: panel || desktop ? 'system' : 'light', mini: true }
function BuildNotice({ settings }: { settings: () => void }) {
  const [installed,set] = useState(document.documentElement.dataset.installed)
  useEffect(()=>{
    const update = ()=>set(document.documentElement.dataset.installed)
    window.addEventListener('atlas:build',update)
    update()
    return ()=>window.removeEventListener('atlas:build',update)
  },[])
  return installed && installed!==ATLAS_VERSION ? <div className="build-notice" role="status">
    <CircleAlert size={15}/><span>本页 {ATLAS_VERSION}，本机已安装 {installed}。请先在设置中切换新版；若为手动安装，请重启 agentatlas MCP 后再打开。</span>
    <button className="text-button" onClick={settings}>查看设置</button>
  </div> : null
}
const views = [
  { key: 'directions', title: '路线树', icon: GitFork },
  { key: 'tree', title: '执行树', icon: Workflow },
  { key: 'messages', title: '对话树', icon: MessageSquareText },
  { key: 'knowledge', title: '知识边界', icon: Network },
  { key: 'journal', title: '探索日志', icon: History },
] as const
const compactWidth = () => window.innerWidth < 900
function mainChoice(nodes: Branch[], demo: boolean) {
  if (demo) return nodes.find(n => n.id === 'isolate')?.id || nodes.at(-1)?.id
  return nodes.findLast(n => n.entries.some(e => ['check', 'edit'].includes(e.kind) || e.result === 'error'))?.id || nodes.at(-1)?.id
}
function useSaved<T>(key: string, fallback: T, error: () => void): [T, (value: T) => void] {
  const [memory, set] = useState<{ key: string; current: T }>(() => ({ key, current: recall(key, fallback) }))
  if (memory.key !== key) {
    set({ key, current: recall(key, fallback) })
  }
  useEffect(() => {
    const sync = (e: Event) => {
      const changed = (e as CustomEvent<string>).detail
      if (!changed || changed === key) set({ key, current: recall(key, fallback) })
    }
    window.addEventListener('atlas:preference', sync)
    return () => window.removeEventListener('atlas:preference', sync)
  }, [key])
  const update = (value: T) => {
    set({ key, current: value })
    if (!remember(key, value)) error()
  }
  return [memory.key === key ? memory.current : fallback, update]
}

export function App({ recover }: { recover: boolean }) {
  const source = useSource(recover)
  const control = useDesktop()
  const { session, start, end, entries, warnings } = source.segment
  const waiting = source.waiting
  const demo = session.source === 'demo' && !waiting
  const placeholder = demo && source.loading
  const [view, setView] = useState<View>('directions')
  const routes = view === 'directions'
  const [routeSearch, searchRoutes] = useState(false)
  const [routeId, selectRoute] = useState<string>()
  const [summary, summarize] = useState(false)
  const [method, selectMethod] = useState<string>()
  const [position, move] = useState<RoutePosition & { session?: string }>({})
  const [origin, rememberFrom] = useState<{ view: View; label: string; complete: boolean; inspecting: boolean; concept?: string; search: boolean }>()
  const [operations, showOperations] = useState(false)
  const [execution, locateStage] = useState<ExecutionPosition>({})
  const goalCanvas = view === 'tree' && !demo && !operations
  const [targetEntry, seekEvidence] = useState<string>()
  const [modal, dialog] = useState<DialogType>(null)
  const [project, overview] = useState<string>()
  const [positions, keep] = useState(new Map<string, ProjectPosition>())
  const [destination, locate] = useState<{ session: string; concept?: string; detail?: 'knowledge' | 'tree' | 'journal' | 'search' }>()
  const [chosen, setChosen] = useState<string>()
  const [detail, tab] = useState<Detail>('overview')
  const [highlight, record] = useState<string>()
  const [failureId, setFailure] = useState<string>()
  const [conceptId, setConcept] = useState<string>()
  const [detailed, technical] = useState(false)
  const [topic, setTopic] = useState<string>()
  const [gapsOnly, setGapsOnly] = useState(false)
  const [topicQuery, queryTopics] = useState('')
  const [visits, visit] = useState<{ id?: string; topic?: string; detailed: boolean; people: boolean; inspecting: boolean;
    gapsOnly: boolean; search: boolean; query: string }[]>([])
  const conceptViews = useMemo<ViewMemory>(() => new Map(), [session.id])
  const [inspecting, inspect] = useState(!compactWidth())
  const [people, setPeople] = useState(false)
  const [filter, filterBy] = useState<NodeStatus[]>([])
  const [popover, pop] = useState(false)
  const [compactTools, setCompactTools] = useState(() => matchMedia('(max-width: 625px)').matches)
  useEffect(() => {
    const media = matchMedia('(max-width: 625px)')
    const resize = () => { setCompactTools(media.matches); pop(false) }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const [pin, compare] = useState<string>()
  const [pair, setPair] = useState<[string, string]>()
  const [wide, focus] = useState(false)
  const [dropping, drag] = useState(false)
  const [toast, notify] = useState(window.atlasResume ? '已更新至 v' + ATLAS_VERSION : '')
  const file = useRef<HTMLInputElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const closeTools = () => {
    pop(false)
    popoverRef.current?.querySelector('button')?.focus()
  }
  const storageError = () => notify('仅本次生效：本地存储不可用。')
  useEffect(() => {
    window.addEventListener('atlas:storage-error', storageError)
    return () => window.removeEventListener('atlas:storage-error', storageError)
  }, [])
  const [settings, setSettings] = useSaved<Settings>('settings', defaultSettings, storageError)
  const updates = useUpdates(settings, source.resume)
  const [edits, correct] = useSaved<LinkEdits>('edits:' + session.id, {}, storageError)
  const [notes, saveNotes] = useSaved<Notes>('notes:' + session.id, {}, storageError)
  const [reads, saveReads] = useSaved<RouteReads | null>('routeReads:' + session.id, null, storageError)
  const [savedMarks, saveMarks] = useSaved<Marks>('marks', {}, storageError)
  const [sample, saveSample] = useSaved<Marks>('sampleMarks', demoMarks, storageError)
  const [vocabulary, saveTerms] = useSaved<Record<string, ProjectTerm[]>>('terms', {}, storageError)
  const [checks, saveChecks] = useSaved<CheckLinks>('checks', {}, storageError)
  const scope = session.scope || session.id
  const terms = vocabulary[scope] || NO_TERMS
  const marks = useMemo(() => demo ? sample : marksFor(savedMarks, session), [demo, sample, savedMarks, session])
  const identity = session.id + '/' + start + (source.browsing ? ':' + end : '')
  const messages = view === 'messages'
  const goalKnowledge = view === 'knowledge' && !detailed
  const overviewView = routes || messages || goalCanvas || goalKnowledge
  const player = useReplay(entries, identity, !!modal || project != null || !!pin || wide || routes)
  const book = useDirections(source, player.visible, overviewView && !waiting && !placeholder && project == null, player.replaying)
  const overviewKey = session.id + '/' + book.sides.filter
  const topicScroll = useMemo(() => new Map<string,number>(), [overviewKey])
  const chatMemory = useMemo<ChatMemory>(() => ({ expanded:new Set() }), [overviewKey])
  const complete = !source.browsing && !player.replaying
  const reviewReady = complete && book.mainReady
  const [sideProof, viewSideProof] = useState<{ id:string; session:Session; root:string }>()
  const sideOf = (ref:Reference) => book.sides.sessions.find(s => ref.id.startsWith(s.id + ':'))
  const selectedSide = book.sides.sessions.find(s => s.id === book.sides.scope)
  const canvasTask = goalCanvas && (book.map?.goals.find(g => g.id === execution.task) || book.map?.current)
  const canvasRef = canvasTask && (canvasTask.request || canvasTask.facts[0])
  const canvasSide = selectedSide || (canvasRef ? sideOf(canvasRef) : undefined)
  const scopedCanvas = goalCanvas && !!book.sides.streams.length
  const place = position.session === session.id ? position : {}
  const annotation = reviewReady && !place.auto ? source.segment.review : undefined
  const all = place.all ?? !demo
  const grouping = place.raw ? undefined : source.topicModel
  const reviewAvailable = reviewReady && !!source.segment.review
  const reviewError = reviewReady ? source.segment.reviewError : undefined
  const liveRoutes = routes && !summary && source.live && !player.replaying && project == null
  const { projection, retained, pending: groupingPending, failed: groupingFailed } = useProjection(book.map, session.title, annotation, grouping,
    goalKnowledge ? 'knowledge' : routes && !summary ? all ? 'routeMap' : 'tasks' : undefined,
    liveRoutes ? {
      key: [overviewKey, all, !!place.auto, !!place.raw].join('/'),
      pending: book.pending, scope: book.scope, skipped: book.skipped, reviewAvailable, reviewError,
    } : undefined)
  const routeMap = routes && !summary && all ? projection?.routeMap : undefined
  const activeMap = liveRoutes ? routeMap ?? projection?.automatic : undefined
  // Capture byte boundaries, not the possibly incomplete first projection.
  // Loading older pages or switching grouping must not create unread routes.
  const openingSize = useRef<{ id:string; size:number } | undefined>(undefined)
  useEffect(() => {
    if (!liveRoutes || reads && reads.through[session.id] <= session.size) {
      openingSize.current = undefined
      return
    }
    if (openingSize.current?.id !== session.id)
      openingSize.current = { id:session.id, size:source.segment.partialFrom ?? session.size }
    if (!book.sides.ready) return
    const through = Object.fromEntries(book.sides.sessions.map(s => [s.id, s.size]))
    through[session.id] = Math.min(openingSize.current.size, session.size)
    saveReads({ through, opened: {} })
  }, [liveRoutes, session, book.sides.ready, book.sides.sessions, reads])
  const unread = useMemo(() => activeMap && reads ? unreadRoutes(activeMap, reads) : new Map<string,number>(), [activeMap, reads])
  const markRead = (id: string) => {
    const offset = unread.get(id)
    if (offset != null && reads) saveReads({ ...reads, opened: { ...reads.opened, [id]:offset } })
  }
  const knowledge = goalKnowledge ? projection?.knowledge : undefined
  // Base ownership on the unfiltered topic. A search result or a shared
  // facet in another thread must not move a personal rating between files.
  const topicSides = useMemo(() => {
    const owners = new Map<string,Session>()
    for (const t of knowledge?.topics || []) {
      const ref = t.question || t.insights[0]?.sources[0]?.source
      const side = selectedSide || (ref && sideOf(ref))
      if (side) owners.set(t.id,side)
    }
    return owners
  }, [knowledge,selectedSide,book.sides.sessions])
  const sideRatings = useMemo(() => new Map([...new Set(topicSides.values())].map(s => [s.id, marksFor(savedMarks,s)])), [savedMarks,topicSides])
  const chat = useMemo(() => messages && book.map ? conversation(book.map) : undefined, [messages,book.map])
  const tasks = routes && !summary && !all && projection ? projection.tasks : []
  const latestTask = tasks.find(t => t.latest) || tasks.at(-1)
  const solutions = tasks.find(t => t.routes.some(r => r.id === method)) || tasks.find(t => t.task.id === routeId) || latestTask
  const task = solutions?.task || book.map?.current
  // Route and conversation views don't need the operation tree or concept index.
  // Keep one lazy snapshot so an evidence click and its inspector share the work.
  const getAtlas = useMemo(() => {
    let value: ReturnType<typeof buildAtlas> | undefined
    return () => value ??= buildAtlas(player.visible, session, edits, terms, checks)
  }, [player.visible, session, edits, terms, checks])
  const details = !overviewView || goalKnowledge || modal === 'search' ? getAtlas() : undefined
  const nodes = details?.nodes ?? []
  const concepts = details?.concepts ?? []
  const defaultNode = source.fromStart && !player.replaying ? (nodes[1] || nodes[0])?.id :
    source.live && !player.replaying && source.watch ? nodes.at(-1)?.id : mainChoice(nodes, demo)
  const node = nodes.find(n => n.id === chosen) || nodes.find(n => n.id === defaultNode) || nodes[0]
  const concept = concepts.find(c => c.id === conceptId) || concepts.find(c => c.id.startsWith('term:')) ||
    concepts.find(c => c.group !== '语言' && c.group !== '工具链' && c.group !== '项目术语' && c.group !== '测试') || concepts[0]
  const candidates = useMemo(() => view === 'knowledge' && concept ? linkableChecks(player.visible, concept) : [], [view, player.visible, concept])
  const projectSessions = useMemo(() => project != null ? source.catalog.sessions.filter(s => projectHandle(s) === project) : [],
    [source.catalog, project])
  const projectScope = projectSessions[0]?.scope || projectSessions[0]?.id || ''
  const loading = source.loading
  const hasEvents = !waiting && (book.sides.onlySide ? book.sides.streams.length > 0 :
    entries.length > 0 || overviewView && (start > 0 || book.sides.streams.length > 0))
  const watching = source.live && source.watch && !player.replaying
  const away = watching && (goalCanvas ? !!execution.task : node?.id !== nodes.at(-1)?.id)
  const latest = () => { setChosen(undefined); tab('overview'); record(undefined); compare(undefined); filterBy([]); locateStage({}) }
  const toggleWatch = () => {
    if (source.watch) setChosen(node?.id ?? chosen ?? getAtlas().nodes.at(-1)?.id)
    else latest()
    source.follow(!source.watch)
  }
  const openModal = (type: DialogType) => { pop(false); dialog(type) }
  const close = () => dialog(null)
  const review = (failure?: Entry) => { setFailure(failure?.id); openModal('failures') }
  const show = (id: string, which: Detail = 'overview', event?: string) => {
    setChosen(id); tab(which); record(event); inspect(true)
  }
  const changeView = (v: View) => {
    overview(undefined); setView(v); pop(false); compare(undefined)
    if (v !== 'tree') rememberFrom(undefined)
    searchRoutes(false)
    if (v === 'directions') summarize(false)
    if (v === 'knowledge' && view !== 'knowledge') {
      technical(false); setPeople(false); visit([]); setTopic(undefined); setGapsOnly(false); queryTopics('')
    }
    if (v !== view) { inspect(!compactWidth()); focus(false) }
  }
  const goNode = (id: string, twice = false) => {
    if (pin && !twice) {
      if (pin === id) { notify('请选择另一个节点进行对比'); return }
      setPair([pin, id]); compare(undefined); dialog('compare'); return
    }
    const n = nodes.find(n => n.id === id)
    const target = twice ? n?.status !== 'failed' && n?.entries.some(e => e.diff) ? 'diff' : 'evidence' : 'overview'
    changeView('tree'); showOperations(true); show(id, target)
  }
  const rememberConcept = () => {
    if (view === 'knowledge') visit(old => [...old.slice(-49), { id: concept?.id, topic, detailed, people, inspecting,
      gapsOnly, search:routeSearch, query:topicQuery }])
  }
  const previousConcept = visits.findLastIndex(item => !item.detailed || !item.id || concepts.some(c => c.id === item.id))
  const back = previousConcept < 0 ? detailed ? () => { technical(false); setTopic(undefined) } : undefined : () => {
    const item = visits[previousConcept]
    visit(visits.slice(0, previousConcept))
    setPeople(item.people); setConcept(item.id); inspect(item.inspecting); technical(item.detailed); setTopic(item.topic)
    setGapsOnly(item.gapsOnly); searchRoutes(item.search); queryTopics(item.query)
  }
  const layer = (details: boolean, side = selectedSide) => {
    if (details && (side || book.sides.onlySide)) { void openDetail(side,'knowledge'); return }
    if (details === detailed && (details || !topic)) return
    rememberConcept()
    technical(details)
    searchRoutes(false)
    if (details) { setConcept(concept?.id); inspect(!compactWidth()) }
    else setTopic(undefined)
  }
  const goConcept = (id: string) => {
    if (!detailed || id !== concept?.id) rememberConcept()
    changeView('knowledge'); technical(true); setConcept(id); inspect(true); focus(false)
  }
  const returnPoint = () => ({ view, complete, inspecting, concept:concept?.id, search:routeSearch,
    label: routes ? routeMap ? '全程路线树' : '路线树' : messages ? '对话树' : goalCanvas ? '目标画布' : '知识边界' })
  const goEvidence = (e: Entry) => {
    const n = getAtlas().byEntry.get(e.id)
    if (view === 'knowledge' && detailed) rememberFrom(returnPoint())
    if (n) { filterBy([]); changeView('tree'); showOperations(true); show(n.id, 'evidence', e.id) }
  }
  const reveal = async (ref: Reference) => {
    const side = sideOf(ref)
    if (side) { viewSideProof({id:ref.id, session:side, root:session.id}); return }
    const present = player.visible.find(e => e.id === ref.id)
    if (present) { rememberFrom(returnPoint()); goEvidence(present); return }
    const offset = Number(ref.id.slice(session.id.length + 1))
    if (!ref.id.startsWith(session.id + ':') || !Number.isSafeInteger(offset) || offset < 0 || offset >= start) {
      notify('未能定位原始事件，请刷新当前对话。')
      return
    }
    if (await source.open(session, { from: offset })) {
      rememberFrom(returnPoint())
      seekEvidence(ref.id)
    }
  }
  const restoreOrigin = async () => {
    if (!origin) return
    if (origin.complete && source.browsing && !await source.open(session)) return
    if (origin.complete) player.jump(null)
    setView(origin.view)
    searchRoutes(origin.search)
    if (origin.view === 'tree') showOperations(false)
    if (origin.view === 'knowledge') setConcept(origin.concept)
    inspect(origin.inspecting); rememberFrom(undefined)
  }
  const fullRoute = () => {
    if (source.browsing) void source.open(session)
    player.jump(null)
  }
  const link = (id: string) => { show(id); openModal('relation') }
  const mark = (id: string, value: Mark, owner = session) => demo ? saveSample({ ...sample, [id]: value }) : saveMarks(withMark(savedMarks, owner, id, value))
  const storeTerms = (next: ProjectTerm[], target?: string, deleted?: string) => {
    saveTerms({ ...vocabulary, [scope]: next })
    if (deleted) {
      const linked = Object.keys(checks).filter(id => checks[id].includes(deleted))
      if (linked.length) saveChecks(associate(checks, deleted, linked, new Set()))
      if (demo) {
        const updated = { ...sample }
        delete updated[deleted]
        saveSample(updated)
      } else saveMarks(forgetTerm(savedMarks, scope, deleted))
      if (conceptId === deleted) setConcept(undefined)
    }
    close()
    if (target) goConcept(target)
    notify(deleted ? '已移除项目术语和相关标注' : '术语已保存到本机')
  }
  const open = (s: Session, concept?: string, full?: boolean, knowledge?: boolean) => {
    close(); overview(undefined); changeView('directions'); resetView(); player.jump(null)
    if (full) move({ session: s.id, all: true })
    void source.open(s).then(ok => { if (ok && (concept || knowledge)) locate({ session: s.id, concept }) })
  }
  const openDetail = async (side: Session | undefined, detail: 'knowledge' | 'tree' | 'journal' | 'search') => {
    if (!side) { notify('请先选择可用的侧聊。'); return }
    if (await source.open(side)) locate({session:side.id, detail})
  }
  const resetView = () => {
    setChosen(undefined); setConcept(undefined); compare(undefined); setPair(undefined)
    tab('overview'); record(undefined); inspect(!compactWidth()); filterBy([]); focus(false)
  }
  const importLog = async (input?: File) => {
    close()
    if (await source.importFile(input)) { changeView('directions'); resetView(); notify('已在本机解析会话') }
  }
  const upload = () => {
    if (extension || desktop) { void importLog(); return }
    file.current?.click()
  }
  const returnToThread = async () => {
    close()
    if (await source.matchThread(waiting ? 'boot' : 'return')) {
      overview(undefined); changeView('directions'); resetView(); player.jump(null)
    }
  }
  const startCompare = () => {
    if (!node) return
    compare(pin ? undefined : node.id)
    if (!pin && compactWidth()) inspect(false)
  }
  const expand = () => { focus(v => !v); if (!wide) inspect(false); else inspect(!compactWidth()) }
  const hide = () => inspect(false)
  const step = (i: number) => { player.jump(i); compare(undefined) }
  const seek = (percent: number) => { close(); player.jump(null); resetView(); void source.seek(percent) }
  const updateSettings = (s: Settings) => setSettings(s)
  const runSearch = () => {
    if (project == null && hasEvents) {
      if (routes || messages || goalKnowledge) {
        if (goalKnowledge && !routeSearch) queryTopics('')
        searchRoutes(v => !v)
      }
      else if (goalCanvas && (canvasSide || book.sides.onlySide)) void openDetail(canvasSide,'search')
      else openModal('search')
    }
  }
  const filterNodes = (values: NodeStatus[]) => {
    filterBy(values)
    if (values.length && (node?.isRoot || !values.includes(node?.status))) {
      const match = nodes.findLast(n => !n.isRoot && values.includes(n.status))
      if (match) { setChosen(match.id); tab('overview'); record(undefined) }
    }
  }
  useEffect(() => { resetView() }, [identity])
  useEffect(() => {
    setView('directions'); searchRoutes(false); selectRoute(undefined); summarize(false); selectMethod(undefined)
    queryTopics(''); setGapsOnly(false)
    rememberFrom(undefined); visit([]); technical(false); setTopic(undefined); setPeople(false); showOperations(false); locateStage({})
  }, [session.id])
  useEffect(() => {
    if (!targetEntry || loading || player.replaying) return
    const target = player.visible.find(e => e.id === targetEntry)
    if (target) goEvidence(target)
    else notify('原始记录已变化，无法定位这条证据。')
    seekEvidence(undefined)
  }, [targetEntry, identity, loading, player.replaying])
  useEffect(() => { if (source.pickFirst) openModal('switch') }, [source.pickFirst])
  useEffect(() => {
    if (!destination || loading || player.replaying) return
    if (destination.session === session.id) {
      if (destination.detail) {
        changeView(destination.detail === 'search' ? 'tree' : destination.detail)
        if (destination.detail === 'tree' || destination.detail === 'search') showOperations(true)
        if (destination.detail === 'knowledge') technical(true)
        if (destination.detail === 'search') openModal('search')
      } else if (!destination.concept) changeView('knowledge')
      else if (getAtlas().concepts.some(c => c.id === destination.concept)) goConcept(destination.concept)
      else notify('记录已变化，当前片段未找到该概念。')
    }
    locate(undefined)
  }, [destination, identity, loading, player.replaying])
  useEffect(() => {
    if (!loading) caption(projectSessions[0]?.project || (demo ? '示例' : session.project))
  }, [loading, session.project, demo, projectSessions])
  useEffect(() => {
    if (!player.replaying) {
      setChosen(undefined); record(undefined); tab('overview')
      return
    }
    if (!player.current) return
    const n = getAtlas().byEntry.get(player.current.id)
    setChosen(n?.id)
    if (view === 'knowledge' && detailed) setConcept(n?.concepts[0])
    tab('overview'); record(undefined)
  }, [player.replaying ? player.index : null])
  useEffect(() => {
    if (!watching || loading || project != null || modal || pin) return
    let active = true
    const accept = () => active && !document.hidden && !document.querySelector('dialog[open], .selection-menu')
    const poll = () => { if (accept()) void source.tick(accept) }
    const timer = window.setInterval(poll, 1000)
    document.addEventListener('visibilitychange', poll)
    poll()
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', poll) }
  }, [source.tick, watching, loading, modal, project, pin])
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const root = document.documentElement
      root.dataset.theme = settings.theme === 'system' ? root.dataset.hostTheme || (mq.matches ? 'dark' : 'light') : settings.theme
    }
    apply()
    mq.addEventListener('change', apply)
    window.addEventListener('atlas:theme', apply)
    return () => { mq.removeEventListener('change', apply); window.removeEventListener('atlas:theme', apply) }
  }, [settings.theme])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => notify(''), 3000)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    const dismiss = (e: PointerEvent) => { if (!popoverRef.current?.contains(e.target as Node)) pop(false) }
    const keydown = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return
      if (e.key === 'F1') { e.preventDefault(); openModal('guide'); return }
      if (desktop && e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); upload(); return }
      if (e.altKey && e.key === 'ArrowLeft' && project == null) {
        const action = origin ? restoreOrigin : view === 'knowledge' && back
        if (action) { e.preventDefault(); void action() }
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); runSearch(); return }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') {
        if (popover) closeTools()
        else if (pin) compare(undefined)
        else if (wide) expand()
        else if (project != null) overview(undefined)
        else if ((messages || goalKnowledge) && routeSearch) searchRoutes(false)
        else if (goalKnowledge && back) back()
        else if (inspecting) inspect(false)
      }
      if (popover || project != null || !hasEvents || routes || messages || goalKnowledge) return
      if (e.key === 'f' && view === 'tree') expand()
      if (!scopedCanvas && !book.sides.onlySide && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault(); step(player.index + (e.key === 'ArrowLeft' ? -1 : 1))
      }
    }
    window.addEventListener('keydown', keydown)
    window.addEventListener('pointerdown', dismiss)
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('pointerdown', dismiss) }
  })
  const warn = [warnings.invalid ? `${warnings.invalid} 条无效记录` : '', warnings.oversized ? `${warnings.oversized} 条超长记录已略过` : '', warnings.partial ? '等待末行写入' : ''].filter(Boolean).join(' · ')
  const segmented = !!source.older || !!source.newer || source.browsing
  const [left, right] = (pair || []).map(id => nodes.find(n => n.id === id))
  const title = project != null ? '项目总览' : waiting ? '当前对话' : session.title
  const attached = panel && !waiting && session.id === source.catalog.preferred && project == null
  const routeProps: RouteProps = {
    book, inspect: reveal, complete, reset: fullRoute,
    following: source.live ? watching : undefined, toggle: toggleWatch, queryOpen: routeSearch,
    closeSearch: () => searchRoutes(false), chosen: routeId, select: id => { selectRoute(id); selectMethod(undefined) },
  }
  const pending = source.catalog.threadState === 'pending'
  const toolsMenu = view === 'tree' && !goalCanvas && compactTools
  const compareButton = <button className={toolsMenu ? 'tool-option' : 'action' + (pin ? ' on' : '')}
    title="与当前节点对比" aria-label="对比节点" aria-pressed={!!pin} disabled={nodes.length < 2}
    onClick={() => { if (toolsMenu) closeTools(); startCompare() }}>
    <GitCompareArrows /><span>{toolsMenu ? pin ? '取消对比' : '对比节点' : '对比'}</span>
  </button>
  const inspectorButton = <button className={toolsMenu ? 'tool-option' : 'icon'} aria-label="切换详情面板" title="切换详情面板"
    aria-expanded={inspecting} onClick={() => { if (toolsMenu) closeTools(); inspect(!inspecting) }}>
    {inspecting ? <PanelRightClose /> : <PanelRightOpen />}{toolsMenu && (inspecting ? '关闭详情面板' : '打开详情面板')}
  </button>
  if (placeholder) return <div className="loading"><LoaderCircle className="spin" />正在读取本机记录…</div>
  return <BranchNotes.Provider value={notes}><main data-panel={panel || undefined} className={`app ${wide ? 'focus-mode' : ''} ${inspecting && view !== 'journal' && project == null && hasEvents ? 'inspecting' : ''}`}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drag(true) } }}
    onDragLeave={e => { if (!e.relatedTarget) drag(false) }}
    onDrop={e => { e.preventDefault(); drag(false); const f = e.dataTransfer.files[0]; if (f) void importLog(f) }}>
    <input type="file" ref={file} hidden accept=".jsonl,.ndjson,.json" onChange={e => {
      const f = e.target.files?.[0]; if (f) void importLog(f); e.target.value = ''
    }} />
    {!wide && <header className="topbar">
      {panel ? <Brand compact /> : <><Brand /><i className="divider brand-divider" /></>}
      <div className="session-heading">
      <div className="breadcrumb">
        {!waiting && <><button className="project-crumb" title={session.source === 'codex' && project == null ? '查看项目总览' : '选择项目'}
          onClick={() => {
            if (session.source === 'codex' && project == null) {
              compare(undefined); overview(projectHandle(session)); void source.refresh(source.archives)
            } else openModal('switch')
          }}><FolderClosed size={17} /><span className="project-name">{projectSessions[0]?.project ?? session.project}</span></button>
        <ChevronRight className="crumb-right" size={14} /></>}
        <button className="session-crumb" data-testid="switch" title="切换项目与会话" aria-label="切换项目与会话" onClick={() => openModal('switch')}>
          {desktop && <span className="session-label">会话</span>}
          <strong title={title}>{title}</strong><ChevronDown size={15} />
        </button>
      </div>
      {panel && !waiting && source.catalog.threadState !== 'unlinked' && (attached ?
        <span className="thread-match" title="已按 Codex 对话 ID 匹配"><LocateFixed size={14} />本对话</span> :
        <button className="thread-match back" title="回到本对话" aria-label="回到本对话" disabled={loading} onClick={returnToThread}>
          <LocateFixed size={14} /><span>回到本对话</span>
        </button>)}
      {panel && <span className="panel-build" title="当前面板版本">v{ATLAS_VERSION}</span>}
      </div>
      {demo && project == null && <span className="sample-badge">示例</span>}
      <div className="top-actions">
        <AppButton control={control} session={waiting || project ? undefined : session} error={notify}/>
        {desktop && (project == null && canJump(session)
          ? <CodexButton session={session} error={notify}/> : <CodexButton error={notify}/>)}
        {project == null && !waiting && <button className={`connection ${watching || (demo && source.catalog.connected) ? 'connected' : ''}`}
          title={source.live ? '仅切换本地增量读取，不影响 Codex 执行' : source.browsing ? '返回最新片段' : '选择本机 Codex 会话'}
          onClick={() => source.live ? player.replaying ? player.jump(null) : toggleWatch() : source.browsing ? seek(100) : openModal('switch')}>
          <i /><span>{source.live ? (player.replaying ? '历史回放' : watching ? '本地监听' : '暂停监听') :
            source.browsing ? '历史片段' : source.catalog.connected ? '已连接 Codex' : standalone ? '离线模式' : '本地模式'}</span>
        </button>}
        <i className="divider" />
        <button className="action" aria-label="导入" title="导入 Codex JSONL 或 JSON 快照" onClick={upload}><Upload /><span>导入</span></button>
        {project == null && <button className="action" aria-label="导出" title={routes ? summary ? '导出方向摘要' : routeMap ? '导出全程路线树' : '导出路线复盘' : messages ? '导出对话树' : goalKnowledge ? '导出目标知识' : '导出报告'} disabled={!hasEvents || groupingPending || overviewView && book.pending || routes && !task && !routeMap?.count} onClick={() => openModal('export')}><Download /><span>导出</span></button>}
        <button className="icon guide-action" title="使用导览 (F1)" aria-label="使用导览" onClick={() => openModal('guide')}><Compass /></button>
        <button className={updates.pending ? 'icon has-release' : 'icon'} title={updates.pending ? '可更新至 v' + updates.pending : '偏好设置'} aria-label="偏好设置" onClick={() => openModal('settings')}><Settings2 /></button>
      </div>
    </header>}
    {panel && <BuildNotice settings={() => openModal('updates')}/>}
    {!wide && updates.pending && !updates.installed && <div className="banner release-banner" role="status">
      AgentAtlas v{updates.pending} 可用<button className="text-button" onClick={() => openModal('updates')}>查看更新<ChevronRight size={13}/></button>
    </div>}
    {project == null && !wide && !waiting && <div className="viewbar">
      <nav aria-label="视图" className="view-tabs">
        {views.map(({ key, icon: Icon, title }) => <button key={key} className={view === key ? 'current' : ''} aria-label={title} aria-current={view === key ? 'page' : undefined} onClick={() => {
          if (key === 'journal' && book.sides.onlySide) { void openDetail(selectedSide,'journal'); return }
          if (key === 'tree') { showOperations(false); rememberFrom(undefined) }
          changeView(key)
        }}>
          <Icon />{title}</button>)}
      </nav>
      <div className="view-tools">
        {routes && <button className={'action' + (summary ? ' on' : '')} aria-label="对话概览" aria-pressed={summary} title={summary ? '返回技术路线树' : '切换到对话概览'}
          onClick={() => { summarize(!summary); searchRoutes(false) }}><ListTree /><span>{summary ? '返回路线树' : '对话概览'}</span></button>}
        <button className="quick-search" title="搜索当前会话 (Ctrl K)" aria-label="搜索当前会话" onClick={runSearch} disabled={!hasEvents}><Search /><span>搜索</span><kbd>Ctrl K</kbd></button>
        {view === 'tree' && !demo && <button className="action execution-mode" onClick={() => {
          if (goalCanvas && (canvasSide || book.sides.onlySide)) { void openDetail(canvasSide,'tree'); return }
          showOperations(!operations); compare(undefined); filterBy([]); pop(false); inspect(!compactWidth())
        }} aria-label={operations ? '目标画布' : '操作明细'} title={operations ? '返回目标与阶段画布' : canvasSide ? '打开侧聊的操作明细：' + canvasSide.title : '查看操作明细及命令'}>
          {operations ? <Workflow/> : <ListTree/>}<span>{operations ? '目标画布' : '操作明细'}</span>
        </button>}
        {view === 'tree' && !goalCanvas && <>
          <div ref={popoverRef} className="filter-wrap" onBlur={e => {
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) pop(false)
          }}>
            <button className={`action ${filter.length || popover || toolsMenu && pin ? 'on' : ''}`} aria-expanded={popover}
              aria-label={toolsMenu ? '更多执行工具' : '筛选'} title={toolsMenu ? '对比、详情与状态筛选' : '按状态筛选'} onClick={() => pop(!popover)}>
              {toolsMenu ? <Ellipsis /> : <><ListFilter /><span>筛选</span></>}{!!filter.length && <b>{filter.length}</b>}</button>
            {popover && <FilterMenu set={filterNodes} value={filter} nodes={nodes}>
              {toolsMenu && <div className="tool-options">{compareButton}{inspectorButton}</div>}
            </FilterMenu>}
          </div>
          {!toolsMenu && compareButton}
        </>}
        {!toolsMenu && (view === 'tree' || view === 'knowledge' && detailed) && <><i className="divider" />{inspectorButton}</>}
      </div>
    </div>}
    {project == null && overviewView && <SideScope sides={book.sides} change={value => {
      book.sides.change(value)
      selectRoute(undefined); selectMethod(undefined); locateStage({}); setTopic(undefined); visit([])
      move({session:session.id, all:place.all, auto:place.auto, raw:place.raw})
    }}/>}
    {source.error && <div className="banner danger" role="alert"><CircleAlert size={15} />{source.error}
      <button className="icon small" aria-label="关闭错误提示" onClick={() => source.setError('')}><X /></button></div>}
    {!waiting && !demo && (!source.topicModel || groupingFailed) && project == null && (routes || goalKnowledge) &&
      <div className="banner" role="status"><CircleAlert size={15} />主题模型读取失败，暂按原任务显示。重新打开会话可重试。</div>}
    {project == null && view === 'knowledge' && !waiting && <KnowledgeNav detailed={detailed} back={back} change={layer} session={selectedSide || session} total={book.sides.onlySide ? undefined : concepts.length}
      sideScope={book.sides.onlySide ? '仅看侧聊' : book.sides.streams.length ? '含侧聊' : undefined}
      project={session.source === 'codex' ? () => {
        const project = projectHandle(session)
        keep(old => new Map(old).set(project, {page:0,tab:'knowledge'}))
        overview(project); void source.refresh(source.archives)
      } : undefined}/>}
    {project == null && !overviewView && (origin || segmented || warn) && <div className="banner slice">
      {origin && <button className="text-button" disabled={loading} onClick={restoreOrigin}><ArrowLeft size={14}/>返回{origin.label}</button>}
      {source.older && <button className="text-button" disabled={loading} onClick={source.older}><ArrowLeft size={13} />更早</button>}
      {segmented && <button className="text-button seek-file" aria-label="定位日志片段" disabled={loading}
        title={`按文件位置跳转 · ${size(start)} – ${size(end)} / ${size(session.size)}`} onClick={() => openModal('seek')}>
        定位片段<span>{size(start)} – {size(end)} / {size(session.size)}</span><ChevronDown size={14} /></button>}
      {source.newer && <button className="text-button" disabled={loading} onClick={source.newer}>较新<ArrowRight size={13} /></button>}
      {source.browsing && <button className="text-button" disabled={loading} onClick={() => seek(100)}>最新<ChevronsRight size={14} /></button>}
      {warn && <span title={warn}>{warn}</span>}
    </div>}
    {project != null ? <Project key={project} sessions={projectSessions} open={open} close={() => overview(undefined)} refresh={() => source.refresh(source.archives)}
      position={positions.get(project) || { page: 0, tab: 'overview' }}
      move={p => keep(old => new Map(old).set(project, p))}
      terms={vocabulary[projectScope] || NO_TERMS} checks={checks} marks={savedMarks} /> :
      <div className={`workspace ${view}`}>
        {waiting && loading ? <div className="panel-opening" role="status"><Brand compact />正在匹配当前对话…</div> :
          waiting ? <Blank icon={MessageSquareText}
          title={source.error ? '无法载入当前对话' : pending ? '正在等待本对话的记录' : '请选择本地会话'}
          hint={loading || source.error ? '' : pending ? '本地记录写入后将自动显示。云端或临时对话可以手动导入。' :
            source.catalog.threadState === 'ambiguous' ? '找到多份同 ID 的记录，请手动选择。' :
            source.catalog.threadState === 'unlinked' ? 'Codex 未提供对话 ID。请选择会话或导入记录。' :
            '没有找到对应的本地记录。可以选择已有会话，或导入 JSONL 文件。'}>
          {!loading && <div className="row wrap">
            <button className="btn primary" onClick={() => openModal('switch')}>选择会话</button>
            <button className="btn" onClick={returnToThread}>重新匹配</button>
          </div>}
        </Blank> : groupingPending && !projection ? <div className="topic-loading" role="status"><LoaderCircle className="spin" />正在整理技术路线…</div>
          : hasEvents && routes ? summary ? <Directions key={overviewKey} {...routeProps} /> :
          <Solutions key={overviewKey} {...routeProps} book={retained ? { ...book, ...retained } : book}
            tree={solutions} method={method} selectMethod={selectMethod} unread={unread} markRead={markRead}
            tasks={tasks} latestTask={latestTask} canMerge={!!source.topicModel && !groupingFailed} conversation={() => changeView('messages')}
            routeMap={routeMap} position={place} move={next => move({ ...next, session: session.id })}
            reviewAvailable={retained?.reviewAvailable ?? reviewAvailable}
            reviewError={retained ? retained.reviewError : reviewError} /> : hasEvents ? <>
          {goalCanvas ? <ExecutionView book={book} position={execution} move={locateStage} reveal={reveal} open={inspecting}
            inspect={inspect} mini={settings.mini} wide={wide} expand={expand} reset={fullRoute} /> : view === 'tree' && <>
            <Tree key={identity} nodes={nodes} focus={node?.id} select={goNode} relation={link} filter={filter} minimap={settings.mini} compare={pin} wide={wide} expand={expand} />
            {inspecting && node && <Inspector key={node.id} atlas={getAtlas()} node={node} detail={detail} tab={tab} close={hide}
              select={id => { filterBy([]); goNode(id) }} concept={goConcept} onCompare={startCompare} revisit={() => openModal('revisit')}
              compareWith={id => { compare(undefined); setPair([id, node.id]); openModal('compare') }}
              relation={() => link(node.id)} initial={highlight} review={review} annotate={() => openModal('note')} jump={e => step(entries.indexOf(e))} />}
          </>}
          {chat && <MessageTree key={overviewKey} tree={chat} book={book} memory={chatMemory} inspect={reveal} read={p => source.readPrompt(p,sideOf(p))} reset={fullRoute}
            search={routeSearch} closeSearch={() => searchRoutes(false)} />}
          {knowledge && <KnowledgeGoals key={overviewKey} data={knowledge} book={book} selected={topic}
            query={routeSearch ? topicQuery : undefined} search={value => {
              if (value == null) searchRoutes(false)
              else { queryTopics(value); setTopic(undefined) }
            }} gaps={gapsOnly} filter={value => {
              if (value !== gapsOnly) { rememberConcept(); setGapsOnly(value); setTopic(undefined) }
            }} choose={id => {
            if (id !== topic) { rememberConcept(); setTopic(id) }
          }} marks={marks} mark={mark} topicSides={topicSides} sideRatings={sideRatings} reveal={reveal} details={side => layer(true,side)}
            concepts={concepts} concept={goConcept} scroll={topicScroll} reset={fullRoute}/>}
          {view === 'knowledge' && detailed && <Knowledge atlas={getAtlas()} current={concept} select={goConcept} marks={marks} update={mark} evidence={goEvidence} terms={() => openModal('terms')}
            linkChecks={candidates.length ? () => openModal('checks') : undefined} back={back} memory={conceptViews}
            close={hide} open={inspecting} people={people} setPeople={value => {
              if (value !== people) { rememberConcept(); setPeople(value) }
            }} />}
          {view === 'journal' && <Journal key={identity} fromStart={source.fromStart} entries={player.visible} atlas={getAtlas()} select={goEvidence} review={review} concept={goConcept} jump={e => step(entries.indexOf(e))} seek={player.replaying} />}
          {!wide && !scopedCanvas && (player.replaying || !messages && !goalKnowledge) && <Replay entries={entries} player={player} follow={source.watch} live={source.live} away={away} onWatch={away ? latest : toggleWatch} />}
          {pin && <div className="compare-hint floating"><GitCompareArrows size={16} />请选择另一个节点，与 {nodes.find(n => n.id === pin)?.label} 对比
            <button className="icon small" aria-label="取消对比" onClick={() => compare(undefined)}><X /></button></div>}
        </> : book.sides.onlySide ?
          <Blank icon={MessageSquareText} title={book.sides.missing ? '所选侧聊已移出' : book.sides.error || '正在读取侧聊…'}
            hint={book.sides.missing ? '在上方切换到主对话或其他侧聊。' : '仅查看这条侧聊，不显示主对话的记录。'}/> :
        attached && !segmented && source.live && !source.error ?
          <Blank icon={MessageSquareText} title="本对话还没有可展示的事件"
            hint={watching ? '发出消息或执行操作后，路线树会自动更新。' : '已暂停读取本对话的新记录。'}>
            {!watching && <button className="btn primary" onClick={toggleWatch}>跟随最新</button>}
          </Blank> :
          <Blank icon={FileJson} title="当前片段没有可展示的事件" hint={segmented ? '使用上方的“定位片段”查看文件中的其他位置。' : '请检查文件格式，或选择其他会话。'}>
          <button className="btn" onClick={() => openModal('switch')}>切换会话</button></Blank>}
      </div>}
    {sideProof && sideProof.root === session.id && <SideEvidence key={sideProof.id} {...sideProof}
      close={() => viewSideProof(undefined)} open={() => { viewSideProof(undefined); open(sideProof.session) }}/>}
    {loading && !waiting && <div className="loading"><LoaderCircle className="spin" />正在读取本机记录…</div>}
    {dropping && <div className="drop-zone"><Upload size={35} />松开即可导入 Codex 记录</div>}
    {toast && createPortal(<div className="toast" role="status">{toast}</div>, document.querySelector('dialog[open]') || document.body)}
    <SelectionMenu key={session.id} notify={notify}/>
    {modal === 'switch' && <SessionPicker source={source} close={close} open={open} upload={upload} project={key => { close(); overview(key) }} error={notify} />}
    {modal === 'seek' && <SegmentPicker segment={source.segment} close={close} jump={seek} />}
    {modal === 'guide' && <Guide close={close} sample={() => open(sampleTrace.session)}/>}
    {(modal === 'settings' || modal === 'updates') && <Preferences control={control} settings={settings} guide={() => openModal('guide')} updates={updates} showUpdates={modal === 'updates'} change={updateSettings} close={close} connected={source.catalog.connected}
      trace={source.catalog.sessions[0]?.source === 'trace'} count={source.catalog.sessions.length}
      reset={() => { setSettings(defaultSettings); correct({}); saveNotes({}); saveReads(null); saveMarks({}); saveChecks({}); saveTerms({}); saveSample(demoMarks); source.follow(true); notify('已清除本地标注与偏好') }} />}
    {modal === 'note' && node && <NoteEditor node={node} close={close} save={value => {
      const next = { ...notes }
      if (value) next[node.id] = value
      else delete next[node.id]
      saveNotes(next); close(); tab('overview')
    }} />}
    {modal === 'terms' && <Terms list={terms} session={session} entries={player.visible} atlas={getAtlas()} initial={concept?.id} close={close} store={storeTerms} />}
    {modal === 'checks' && concept && <CheckDialog key={concept.id} atlas={getAtlas()} candidates={candidates} concept={concept} close={close}
      store={selected => { saveChecks(associate(checks, concept.id, candidates.map(e => e.id), selected)); close() }} />}
    {modal === 'search' && <FindDialog atlas={getAtlas()} entries={player.visible} close={close} select={id => { filterBy([]); goNode(id) }} concept={goConcept} evidence={goEvidence} />}
    {modal === 'failures' && <FailureReview atlas={getAtlas()} entries={player.visible} initial={failureId} close={close}
      go={e => { close(); goEvidence(e) }} />}
    {modal === 'relation' && node?.link && <RelationDialog node={node} nodes={nodes} close={close} manual={!!edits[node.id]}
      store={value => { const next = { ...edits }; if (value) next[node.id] = value; else delete next[node.id]; correct(next) }} />}
    {modal === 'revisit' && node && <Revisit node={node} title={session.title} close={close} />}
    {modal === 'compare' && left && right && <Compare a={left} b={right} atlas={getAtlas()} close={close} change={(a,b) => setPair([a.id, b.id])} />}
    {modal === 'export' && (routes || chat || knowledge || scopedCanvas ? <RouteExport book={book} tree={solutions} routeMap={routeMap} close={close} toast={notify}
      digest={chat ? {title:'对话树',file:'messages',text:conversationReport(chat,book.scope)} :
        knowledge ? {title:'目标知识',file:'knowledge',text:knowledgeReport(knowledge,book.scope)} : undefined}/> :
      <Export segment={source.segment} atlas={getAtlas()} marks={marks} cursor={player.index} close={close} toast={notify} />)}
  </main></BranchNotes.Provider>
}
