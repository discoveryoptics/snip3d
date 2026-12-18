import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import { Vector3, Box3 } from 'three'
import {
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  Layers,
  Box,
  Trash2,
  Search,
  Undo2,
  Redo2,
  MousePointer2,
  SquareDashed,
  Scan,
  Focus,
  ScanLine,
  Download,
  History,
  SlidersHorizontal,
  Sun,
  CircleHelp,
  Shell,
  Boxes,
  ScanFace,
  Component,
  Check,
  X,
  PanelLeft,
  PanelRight,
  PanelLeftClose,
  PanelRightClose,
  Maximize,
  ArrowLeft,
  FolderPlus,
} from 'lucide-react'
import { profiles } from './profiles'
import { BackgroundPicker, useImageUrl } from './background'
import { Brand } from './main'
import { views, viewKey, navigationKey } from './navigation'
import { axisColors } from './section'
import { createScene } from './scene'
import {
  parts,
  fmt,
  faceKey,
  materialValue,
  materials,
  treeIndex,
  commit,
  qualityNames,
  importQuality,
} from './model'
import { save } from './storage'
import { parse } from './load'
import './editor.css'

function Field({ value, onSave, ...props }) {
  const [text, set] = useState(value)
  useEffect(() => set(value), [value])
  return (
    <input
      {...props}
      value={text}
      onChange={(e) => set(e.target.value)}
      onBlur={() => {
        if (text.trim() && text !== value) onSave(text.trim())
        else set(value)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') set(value)
      }}
    />
  )
}
function Icon({ label, icon: Symbol, active, ...props }) {
  return (
    <button className={active ? 'on' : ''} aria-label={label} title={label} {...props}>
      <Symbol size={17} />
    </button>
  )
}
function HistoryPanel({ history, locked, jump }) {
  const panel = useRef()
  useLayoutEffect(() => {
    const list = panel.current
    const header = list.querySelector('summary')
    const current = list.querySelector('[aria-current="step"]')
    function reveal() {
      if (!list.open || !list.clientHeight) return
      // Only move the history list, never the property form or the page.
      const row = current.getBoundingClientRect()
      const above = row.top - header.getBoundingClientRect().bottom
      const below = row.bottom - list.getBoundingClientRect().bottom
      if (above < 0) list.scrollTop += Math.floor(above)
      else if (below > 0) list.scrollTop += Math.ceil(below)
    }
    reveal()
    // Opening the native disclosure and resizing the viewport both resize the list.
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [history.at])
  return (
    <details className="history-panel" ref={panel}>
      <summary className="bar">
        <strong>
          <ChevronDown aria-hidden="true" />
          <History aria-hidden="true" />
          操作历史
        </strong>
        <small>
          {history.at + 1} / {history.steps.length}
        </small>
      </summary>
      <div className="history">
        {history.steps.map((s, i) => (
          <button
            key={i}
            disabled={locked}
            aria-current={i === history.at ? 'step' : undefined}
            className={i === history.at ? 'on' : ''}
            onClick={() => jump(i)}
          >
            <span>{i + 1}</span>
            {s.title}
          </button>
        ))}
      </div>
    </details>
  )
}

const actions = [
  ['留壳', Shell],
  ['去壳', Boxes],
  ['去零', Component],
  ['修面', ScanFace],
  ['去隐', EyeOff],
]
const surfaceFields = [
  ['opacity', '透明度', 'transparency'],
  ['metalness', '金属度', 'metalness'],
  ['roughness', '粗糙度', 'roughness'],
]

export function Editor({
  model,
  history: initial,
  restored,
  home,
  run,
  alert,
  guide,
  background,
  changeBackground,
  lighting,
  setLighting,
  profile,
  setProfile,
  inputMode,
  setInputMode,
}) {
  const imageUrl = useImageUrl(background.file)
  const [history, setHistory] = useState(initial),
    [selection, select] = useState([]),
    [faces, setFaces] = useState(new Set())
  const [trim, setTrim] = useState(''),
    [preview, setPreview] = useState(new Set()),
    [threshold, setThreshold] = useState(6)
  const [standard, setStandard] = useState(6),
    [perspective, setPerspective] = useState(false)
  const [surfacePreview, setSurfacePreview] = useState(null)
  const sliding = useRef(null),
    contextMenu = useRef(),
    rightClick = useRef()
  const [mode, setMode] = useState('材质'),
    [tool, setTool] = useState('点选'),
    [section, setSection] = useState(
      initial.section ?? {
        enabled: false,
        limits: [0, 0, 0, 100, 100, 100],
      },
    ),
    [clipHandle, setClipHandle] = useState(null)
  const clip = section.enabled ? section.limits : null
  function closeClip() {
    setClipHandle(null)
    if (section.enabled) setSection({ ...section, enabled: false })
  }
  function releaseClip(index) {
    // The previous slider blurs *after* the next slider's pointerdown.
    setClipHandle((active) => (active === index ? null : active))
  }
  useEffect(() => {
    if (clipHandle == null) return
    const release = () => setClipHandle(null)
    window.addEventListener('blur', release)
    return () => window.removeEventListener('blur', release)
  }, [clipHandle])
  const [search, setSearch] = useState(''),
    [collapsed, fold] = useState(new Set()),
    [rename, setRename] = useState()
  const [stats, setStats] = useState({ triangles: 0, calls: 0 }),
    [status, setStatus] = useState('正在保存')
  const [panels, setPanels] = useState({ left: true, right: true })
  const [drawer, setDrawer] = useState(null)
  const media = useMemo(() => matchMedia('(max-width: 950px)'), [])
  const [narrow, setNarrow] = useState(media.matches)
  const [immersive, setImmersive] = useState(false)
  const immersiveButton = useRef()
  useLayoutEffect(() => {
    const resize = () => {
      setNarrow(media.matches)
      setDrawer(null)
    }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [media])
  const leftOpen = narrow ? drawer === 'left' : panels.left
  const rightOpen = narrow ? drawer === 'right' : panels.right
  function togglePanel(side) {
    if (narrow) setDrawer((current) => (current === side ? null : side))
    else setPanels((current) => ({ ...current, [side]: !current[side] }))
  }
  function restoreInterface() {
    setImmersive(false)
    requestAnimationFrame(() => immersiveButton.current?.focus({ preventScroll: true }))
  }
  const [format, setFormat] = useState('GLB'),
    [compress, setCompress] = useState(true),
    [hierarchy, setHierarchy] = useState(true)
  const host = useRef(),
    view = useRef(),
    pick = useRef(),
    dirty = useRef(!restored),
    saveId = useRef(0),
    tree = useRef()
  const nodes = history.steps[history.at].nodes
  const { byId, children, hidden, collect } = useMemo(() => treeIndex(nodes), [nodes])
  const selected = collect(selection)
  const chosen = parts(nodes).filter((n) => selected.has(n.id))
  const primary = byId.get(selection[0])
  const faceMode = trim === '修面'
  const hiddenCount = parts(nodes).filter((n) => hidden.has(n.id)).length
  const candidates = trim && !faceMode ? preview : new Set()
  const locked = !!trim
  const tiny = (limit) =>
    new Set(
      [...view.current.objects]
        .filter(
          ([id, o]) =>
            !hidden.has(id) &&
            Math.max(...o.geometry.boundingBox.getSize(new Vector3()).toArray()) < limit,
        )
        .map(([id]) => id),
    )
  const total = [...candidates].reduce(
    (sum, id) => sum + (view.current?.objects.get(id)?.geometry.index.count || 0) / 3,
    0,
  )

  function cancel() {
    setTrim('')
    setPreview(new Set())
    setFaces(new Set())
  }
  function change(title, next) {
    view.current.hover(null)
    cancel()
    setHistory((h) => commit(h, title, next))
    select((ids) => ids.filter((id) => next.some((n) => n.id === id)))
  }
  function jump(at) {
    if (at < 0 || at >= history.steps.length || locked) return
    setHistory({ ...history, at })
    select([])
    cancel()
  }
  function edit(ids, attrs, title) {
    change(
      title,
      nodes.map((n) => (ids.has(n.id) ? { ...n, ...attrs } : n)),
    )
  }
  function remove(ids, title = '删除零件') {
    if (!ids.size) return
    const next = nodes.filter((n) => !ids.has(n.id))
    if (!parts(next).length) return alert('至少保留一个零件。')
    change(title, next)
  }
  function toggle(id) {
    const ids = new Set([id])
    const show = hidden.has(id)
    if (show) for (let n = byId.get(id); n.parent; n = byId.get(n.parent)) ids.add(n.parent)
    edit(ids, { hidden: !show }, show ? '显示零件' : '隐藏零件')
  }
  function choose(ids, add = false) {
    if (locked && !faceMode) {
      if (add) {
        const next = new Set(preview)
        for (const id of collect(ids)) next.delete(id)
        setPreview(next)
      }
      return
    }
    const next = add ? new Set(selection) : new Set()
    ids.forEach((id) => (next.has(id) ? next.delete(id) : next.add(id)))
    select([...next])
  }
  pick.current = (hits, add) => {
    const ids = [...hits.keys()]
    if (faceMode) {
      const next = add ? new Set(faces) : new Set()
      for (const [id, indices] of hits)
        for (const f of indices) {
          const key = faceKey(id, f)
          next.has(key) ? next.delete(key) : next.add(key)
        }
      setFaces(next)
      select([...new Set([...next].map((k) => k.split(':')[0]))])
    } else choose(ids, add)
    if (ids.length) {
      setSearch('')
      const next = new Set(collapsed)
      for (let n = byId.get(ids[0]); n?.parent; n = byId.get(n.parent)) next.delete(n.parent)
      fold(next)
      requestAnimationFrame(() =>
        tree.current
          ?.querySelector('[data-node="' + ids[0] + '"]')
          ?.scrollIntoView({ block: 'nearest' }),
      )
    }
  }

  useLayoutEffect(() => {
    try {
      view.current = createScene(
        host.current,
        model,
        (...args) => pick.current(...args),
        setStats,
        (index, isPerspective) => {
          setStandard(index)
          setPerspective(isPerspective)
        },
      )
    } catch {
      alert('无法启动 WebGL 2，请使用支持硬件加速的浏览器。')
      home()
      return
    }
    return () => view.current.destroy()
  }, [])
  useLayoutEffect(() => {
    view.current?.update({
      immersive,
      selected,
      mode,
      faces,
      candidates,
      trim,
      hidden,
      clip,
      clipHandle,
      nodes,
      tool,
      inputMode,
      profile,
      lighting,
      surfacePreview,
    })
  }, [
    immersive,
    selection,
    mode,
    faces,
    preview,
    trim,
    hidden,
    clip,
    clipHandle,
    nodes,
    tool,
    inputMode,
    profile,
    lighting,
    surfacePreview,
  ])

  async function persist() {
    if (!view.current) return
    const id = ++saveId.current
    const full = dirty.current
    dirty.current = false
    setStatus('正在保存')
    const count = [...view.current.objects.values()].reduce(
      (v, o) => v + (o.visible ? o.geometry.index.count / 3 : 0),
      0,
    )
    try {
      await save(model, { ...history, section }, view.current.snapshot(), count, full)
      if (id !== saveId.current) return
      setStatus('已保存至本地')
    } catch {
      dirty.current = true
      if (id !== saveId.current) return
      setStatus('本地保存失败')
      alert('浏览器存储不可用或空间不足，请及时导出。')
    }
  }
  useEffect(() => {
    // Store view settings alongside the model's undo stack, outside its steps.
    // A drag can fire dozens of input events. Snapshot only after release.
    if (clipHandle == null) persist()
  }, [history, section, clipHandle])
  function visibility(action) {
    if (action === 'show') {
      if (hidden.size) edit(hidden, { hidden: false }, '全部显示')
    } else if (chosen.length) {
      if (action === 'hide') edit(new Set(selection), { hidden: true }, '隐藏选中')
      else
        change(
          '孤立显示',
          nodes.map((n) => ({ ...n, hidden: n.mesh != null && !selected.has(n.id) })),
        )
    }
  }
  function surfaceSlider([key, label, id]) {
    const first = materialValue(chosen[0], key)
    const value = surfacePreview?.[key] ?? first
    const mixed = surfacePreview?.[key] == null && chosen.some((n) => materialValue(n, key) !== first)
    const percent = Math.round((key === 'opacity' ? 1 - value : value) * 1000) / 10
    const text = mixed ? '多种值' : percent + '%'
    function commitValue(next) {
      setSurfacePreview(null)
      if (chosen.some((n) => materialValue(n, key) !== next))
        edit(new Set(chosen.map((n) => n.id)), { [key]: next }, '修改' + label)
    }
    function cancelDrag() {
      sliding.current = null
      setSurfacePreview(null)
    }
    return (
      <div className="surface-field" key={key}>
        <div className="row">
          <label htmlFor={id}>{label}</label>
          <span>{text}</span>
        </div>
        <input
          id={id}
          type="range"
          min="0"
          max="100"
          step={key === 'roughness' ? 0.5 : 1}
          value={percent}
          aria-valuetext={text}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return
            sliding.current = { key }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onChange={(e) => {
            const amount = e.currentTarget.valueAsNumber
            const next = (key === 'opacity' ? 100 - amount : amount) / 100
            if (sliding.current?.key === key) {
              sliding.current.value = next
              setSurfacePreview({ [key]: next })
            } else commitValue(next)
          }}
          onPointerUp={() => {
            const drag = sliding.current
            if (drag?.key === key && drag.value != null) commitValue(drag.value)
            sliding.current = null
          }}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
        />
      </div>
    )
  }
  function showMenu(e) {
    e.preventDefault()
    if (immersive || locked || !contextMenu.current?.showPopover) return
    const menu = contextMenu.current
    menu.style.left = Math.max(0, Math.min(e.clientX, innerWidth - 190)) + 'px'
    menu.style.top = Math.max(0, Math.min(e.clientY, innerHeight - 240)) + 'px'
    menu.showPopover()
  }
  useEffect(() => {
    function keys(e) {
      if (immersive && e.key === 'Escape') {
        e.preventDefault()
        restoreInterface()
        return
      }
      if (
        e.isComposing ||
        e.defaultPrevented ||
        sliding.current ||
        document.querySelector('dialog[open],.shade') ||
        contextMenu.current?.offsetWidth ||
        e.target.isContentEditable ||
        e.target.matches('input:not([type=range]),select,textarea')
      )
        return
      const key =
        e.altKey && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (mod && key === 'z' && !locked && !immersive) {
        e.preventDefault()
        jump(history.at + (e.shiftKey ? 1 : -1))
        return
      }
      if (e.target.matches('input[type=range]') && /^(arrow|home|end|page)/.test(key)) return
      const command = navigationKey(e, profile)
      if (command) {
        e.preventDefault()
        view.current?.navigate(...command)
        return
      }
      if (mod || immersive) return
      if (key === 'escape') {
        if (e.repeat) return
        if (drawer) {
          setDrawer(null)
          return
        }
        cancel()
        select([])
        setTool('点选')
        closeClip()
        return
      }
      if (key === 'b' && (!locked || faceMode)) {
        setTool('框选')
        return
      }
      if (locked || e.repeat) return
      if (key === 'a') {
        e.preventDefault()
        select(
          e.altKey
            ? []
            : parts(nodes)
                .filter((n) => !hidden.has(n.id))
                .map((n) => n.id),
        )
      } else if (key === 'h') {
        e.preventDefault()
        visibility(e.altKey ? 'show' : e.shiftKey ? 'isolate' : 'hide')
      } else if (key === 'delete' || key === 'backspace' || key === 'x') {
        if (selection.length) remove(selected)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })

  function start(action) {
    view.current.hover(null)
    if (action === trim) {
      cancel()
      return
    }
    select([])
    setFaces(new Set())
    let ids = new Set()
    if (action === '去隐')
      ids = new Set(
        parts(nodes)
          .filter((n) => hidden.has(n.id))
          .map((n) => n.id),
      )
    if (action === '去零') ids = tiny(threshold)
    if (action === '留壳' || action === '去壳') {
      const exterior = view.current.exterior()
      ids = new Set(
        parts(nodes)
          .filter((n) => !hidden.has(n.id) && exterior.has(n.id) === (action === '去壳'))
          .map((n) => n.id),
      )
    }
    setPreview(ids)
    setTrim(action)
  }
  function confirmTrim() {
    const ids = new Set(candidates)
    if (trim === '去隐') {
      for (const n of nodes) {
        if (n.parent && n.mesh == null && hidden.has(n.id)) {
          const descendants = collect([n.id])
          if (parts(nodes).every((p) => !descendants.has(p.id) || ids.has(p.id))) ids.add(n.id)
        }
      }
      const next = nodes.filter((n) => !ids.has(n.id))
      if (!parts(next).length) return alert('至少保留一个零件。')
      return change(
        '去隐 · ' + candidates.size + ' 个零件',
        next.map((n) => (hidden.has(n.id) ? { ...n, hidden: false } : n)),
      )
    }
    remove(ids, trim + ' · ' + candidates.size + ' 个零件')
  }
  function autoFaces(kind) {
    const keep = kind === '内腔面' ? view.current.exterior(true) : null
    const matched = new Set(),
      v = new Vector3()
    for (const [id, o] of view.current.objects) {
      if (!o.visible) continue
      const g = o.geometry
      g.userData.faces.forEach(({ first, last, id: f }, i) => {
        const key = faceKey(id, f ?? i)
        if (keep) {
          if (!keep.has(key)) matched.add(key)
          return
        }
        const box = new Box3()
        for (let j = 3 * first; j < 3 * (last + 1); j++)
          box.expandByPoint(v.fromBufferAttribute(g.attributes.position, g.index.array[j]))
        const [a, b, c] = box
          .getSize(v)
          .toArray()
          .sort((a, b) => a - b)
        if (
          kind === '小孔'
            ? last - first > 6 && b <= threshold && a > 0.1 * b
            : b < threshold && c > 2 * b
        )
          matched.add(key)
      })
    }
    setFaces(matched)
    select([...new Set([...matched].map((k) => k.split(':')[0]))])
    if (!matched.size) alert('未检测到候选面。可调整阈值或直接点选。')
  }
  function polish(q) {
    run('正在更新曲面', async (progress, signal) => {
      if (q !== -1 && q !== importQuality(model) && !model.levels[q]) {
        const data = await parse(model.source, q, progress, signal, !!model.progressive)
        if (
          data.meshes.length !== model.meshes.length ||
          data.meshes.some((m, i) => m.faces.length !== model.meshes[i].faces.length)
        )
          throw Error('重新网格化后面索引发生变化，已保留原模型。')
        model.levels[q] = data.meshes
        dirty.current = true
      }
      if (signal.aborted) return
      const next = nodes.map((n) => {
        if (n.mesh == null) return n
        const edits = { ...n.edits }
        let changed = false
        model.meshes[n.mesh].faces.forEach((_, i) => {
          if (faces.has(faceKey(n.id, i))) {
            edits[i] = q
            changed = true
          }
        })
        if (!changed) return n
        if (model.meshes[n.mesh].faces.every((_, i) => edits[i] === -1))
          throw Error('不能删除整个零件的所有面，请切换到零件级删除。')
        return { ...n, edits }
      })
      if (q >= 0) setMode('网格')
      change(q < 0 ? '删除 ' + faces.size + ' 个面' : '修面 · ' + qualityNames[q], next)
    })
  }
  function download() {
    run('正在导出 ' + format, async (progress, signal) => {
      const { exportModel } = await import('./export')
      progress(40)
      const blob = await exportModel(format, model, nodes, view.current.objects, compress, hierarchy, {
        signal,
        progress,
      })
      if (signal.aborted) return
      const a = document.createElement('a')
      a.download = model.name.replace(/\.ste?p$/i, '') + '-剪模.' + format.toLowerCase()
      a.href = URL.createObjectURL(blob)
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      persist()
    })
  }
  const matches = new Set()
  if (search)
    for (const node of nodes)
      if (node.name.toLowerCase().includes(search.toLowerCase())) {
        for (let n = node; n; n = byId.get(n.parent)) matches.add(n.id)
      }
  function branch(n, depth = 0) {
    const id = n.id,
      group = n.mesh == null,
      open = search || !collapsed.has(id)
    if (search && !matches.has(id)) return null
    return (
      <React.Fragment key={id}>
        <div
          data-node={id}
          className={
            'node ' +
            (candidates.has(id) ? 'marked' : selected.has(id) ? 'active' : '') +
            (hidden.has(id) ? ' hidden' : '')
          }
          style={{ paddingLeft: depth * 13 + 4 }}
          draggable={!locked && !!n.parent && rename !== id}
          onDragStart={(e) => e.dataTransfer.setData('text/plain', id)}
          onDragOver={(e) => {
            if (!locked && group) e.preventDefault()
          }}
          onDrop={(e) => {
            e.preventDefault()
            const src = e.dataTransfer.getData('text/plain')
            if (!locked && group && byId.get(src)?.parent && !collect([src]).has(id))
              edit(new Set([src]), { parent: id }, '移动层级')
          }}
          onMouseEnter={() => view.current.hover(collect([id]))}
          onMouseLeave={() => view.current.hover(null)}
        >
          {group ? (
            <Icon
              label={open ? '折叠' : '展开'}
              icon={open ? ChevronDown : ChevronRight}
              onClick={() => {
                const next = new Set(collapsed)
                open ? next.add(id) : next.delete(id)
                fold(next)
              }}
            />
          ) : (
            <span className="indent" />
          )}
          {group ? <Layers size={15} /> : <Box size={15} color={n.color} />}
          {rename === id ? (
            <input
              autoFocus
              defaultValue={n.name}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.currentTarget.value = n.name
                  setRename(null)
                }
              }}
              onBlur={(e) => {
                const name = e.target.value.trim()
                if (name && name !== n.name) edit(new Set([id]), { name }, '重命名')
                setRename(null)
              }}
            />
          ) : (
            <button
              className="name ellipsis"
              title={n.name}
              onClick={(e) => choose([id], e.shiftKey || e.metaKey || e.ctrlKey)}
              onDoubleClick={() => {
                if (!locked) setRename(id)
              }}
            >
              {n.name}
            </button>
          )}
          <Icon
            label={hidden.has(id) ? '显示' : '隐藏'}
            icon={hidden.has(id) ? EyeOff : Eye}
            disabled={locked}
            onClick={() => toggle(id)}
          />
          {n.parent && (
            <Icon label="删除" icon={Trash2} disabled={locked} onClick={() => remove(collect([id]))} />
          )}
        </div>
        {open && (children.get(id) || []).map((c) => branch(c, depth + 1))}
      </React.Fragment>
    )
  }
  function addGroup() {
    const parent = primary?.mesh == null && primary ? primary.id : nodes[0].id
    const id = 'g' + Date.now()
    change('新建装配体', [...nodes, { id, name: '新装配体', parent }])
    setRename(id)
  }
  const tri = stats.triangles
  const previewPanel = locked && (
    <div className="floating preview-bar">
      {faceMode ? (
        <>
          <strong>已选 {faces.size} 个面</strong>
          <div className="row">
            {['小孔', '小倒角', '内腔面'].map((x) => (
              <button key={x} title="自动筛选候选面，请检查后再删除" onClick={() => autoFaces(x)}>
                {x}
              </button>
            ))}
          </div>
          <div className="row">
            <select
              disabled={!faces.size}
              value=""
              aria-label="网格精度"
              onChange={(e) => polish(+e.target.value)}
            >
              <option disabled value="">
                网格精度
              </option>
              {qualityNames.map((q, i) => (
                <option value={i} key={q}>
                  {q}
                </option>
              ))}
            </select>
            <button disabled={!faces.size} className="danger" onClick={() => polish(-1)}>
              删除选中面
            </button>
          </div>
          <small>自动识别仅供参考，删除后不会补洞</small>
        </>
      ) : (
        <>
          <strong>
            {trim} · 预计剔除 {candidates.size} 个零件
            {trim !== '去隐' && '，减面 ' + Math.round((100 * total) / (tri || 1)) + '%'}
          </strong>
          <small>{!candidates.size ? '没有匹配的零件' : 'Shift + 点击可排除误选零件'}</small>
        </>
      )}
      {(trim === '去零' || faceMode) && (
        <label className="row">
          {faceMode ? '特征尺寸' : '最长边'} &lt; {threshold} mm
          <input
            type="range"
            min=".5"
            max="100"
            step=".5"
            value={threshold}
            onChange={(e) => {
              const t = +e.target.value
              setThreshold(t)
              if (!faceMode) setPreview(tiny(t))
            }}
          />
        </label>
      )}
      <div className="row">
        <button onClick={cancel}>{faceMode ? '退出修面' : '取消'}</button>
        {!faceMode && (
          <button className="primary" disabled={!candidates.size} onClick={confirmTrim}>
            <Check size={15} />
            确认清理
          </button>
        )}
      </div>
    </div>
  )
  return (
    <div className={immersive ? 'editor immersive' : 'editor'}>
      <header>
        <div className="row">
          <Icon label="返回启动台" icon={ArrowLeft} onClick={home} />
          <Brand onClick={home} />
          <span className="file ellipsis" title={model.name}>
            {model.name}
          </span>
        </div>
        <div className="row">
          <div className="switch">
            <button className={!faceMode ? 'on' : ''} onClick={cancel}>
              零件级
            </button>
            <button className={faceMode ? 'on' : ''} onClick={() => start('修面')}>
              面级
            </button>
          </div>
          <Icon
            label="撤销"
            icon={Undo2}
            disabled={locked || !history.at}
            onClick={() => jump(history.at - 1)}
          />
          <Icon
            label="重做"
            icon={Redo2}
            disabled={locked || history.at === history.steps.length - 1}
            onClick={() => jump(history.at + 1)}
          />
          <div className="panel-tools" role="group" aria-label="面板与显示">
            <Icon
              label="装配结构"
              icon={leftOpen ? PanelLeftClose : PanelLeft}
              active={leftOpen}
              aria-controls="assembly-panel"
              aria-expanded={leftOpen}
              title={leftOpen ? '收起装配结构' : '展开装配结构'}
              onClick={() => togglePanel('left')}
            />
            <Icon
              label="属性与导出"
              icon={rightOpen ? PanelRightClose : PanelRight}
              active={rightOpen}
              aria-controls="properties-panel"
              aria-expanded={rightOpen}
              title={rightOpen ? '收起属性与导出' : '展开属性与导出'}
              onClick={() => togglePanel('right')}
            />
            <Icon
              label="沉浸显示"
              icon={Maximize}
              ref={immersiveButton}
              title="沉浸显示（Esc 或双击视口退出）"
              onClick={() => setImmersive(true)}
            />
          </div>
          <Icon label="使用指南" icon={CircleHelp} onClick={guide} />
        </div>
      </header>
      <div className="workspace">
        <aside className="left" id="assembly-panel" aria-label="装配结构" hidden={!leftOpen}>
          <div className="bar">
            <strong>
              <Layers />
              装配结构
            </strong>
            <Icon label="新建装配体" icon={FolderPlus} disabled={locked} onClick={addGroup} />
          </div>
          <div className="row search">
            <Search size={15} />
            <input placeholder="搜索零件" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button
              title={'清理 ' + hiddenCount + ' 个隐藏项'}
              disabled={!hiddenCount}
              onClick={() => start('去隐')}
            >
              去隐 {hiddenCount}
            </button>
          </div>
          <div className="tree" ref={tree}>
            {branch(nodes[0])}
          </div>
          <div className="bar">
            <small>
              {parts(nodes).length} 个零件 · {hiddenCount} 个隐藏
            </small>
            <button
              disabled={!hiddenCount || locked}
              onClick={() => edit(hidden, { hidden: false }, '全部显示')}
            >
              全部显示
            </button>
          </div>
        </aside>
        <div
          className={'viewport bg-' + background.kind}
          style={
            background.kind === 'custom' && imageUrl
              ? { backgroundImage: 'url(' + imageUrl + ')' }
              : undefined
          }
        >
          <div
            ref={host}
            className="canvas"
            onContextMenu={(e) => {
              if (profile === 'rhino' && e.button === 2) e.preventDefault()
              else showMenu(e)
            }}
            onPointerDown={(e) => {
              if (profile === 'rhino' && e.button === 2)
                rightClick.current = { x: e.clientX, y: e.clientY }
            }}
            onPointerMove={(e) => {
              const p = rightClick.current
              if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) rightClick.current = null
            }}
            onPointerUp={(e) => {
              if (e.button === 2 && rightClick.current) showMenu(e)
              rightClick.current = null
            }}
            onPointerCancel={() => {
              rightClick.current = null
            }}
            onAuxClick={(e) => {
              if (profile === 'fusion' && e.button === 1 && e.detail === 2)
                view.current.navigate('frame')
            }}
            onDoubleClick={immersive ? restoreInterface : undefined}
          />
          <div
            popover="auto"
            ref={contextMenu}
            className="view-menu"
            onClick={() => contextMenu.current.hidePopover()}
          >
            <button onClick={() => view.current.navigate('focus')} disabled={!chosen.length}>
              聚焦选中 <kbd>.</kbd>
            </button>
            <button onClick={() => view.current.navigate('frame')}>
              显示全景 <kbd>Home</kbd>
            </button>
            <button disabled={!chosen.length} onClick={() => visibility('hide')}>
              隐藏选中 <kbd>H</kbd>
            </button>
            <button disabled={!chosen.length} onClick={() => visibility('isolate')}>
              孤立显示 <kbd>Shift H</kbd>
            </button>
            <button disabled={!hidden.size} onClick={() => visibility('show')}>
              全部显示 <kbd>Alt H</kbd>
            </button>
          </div>
          <div className="toptools">
            <div className="row">
              <div className="switch">
                {['线框', '网格', '材质'].map((m) => (
                  <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
                    {m}
                  </button>
                ))}
              </div>
              <Icon label="适应视口 (Home)" icon={Scan} onClick={() => view.current.navigate('frame')} />
              <button
                className="projection"
                title="切换正交与透视 (5)"
                onClick={() => view.current.navigate('projection')}
              >
                {perspective ? '透视' : '正交'}
              </button>
              <BackgroundPicker
                background={background}
                url={imageUrl}
                changeBackground={changeBackground}
              />
            </div>
            <div className="view-options">
              <div role="group" aria-label="标准视角" className="switch views">
                {views.map(([name], i) => (
                  <button
                    key={name}
                    type="button"
                    aria-label={name + '图'}
                    aria-pressed={standard === i && !perspective}
                    title={name + '图 · ' + viewKey(i, profile)}
                    className={standard === i && !perspective ? 'on' : ''}
                    onClick={() => view.current.fit(i)}
                  >
                    {i === 6 ? <Box size={15} /> : name[0]}
                  </button>
                ))}
              </div>
              <label
                className="lighting"
                title={
                  mode === '网格'
                    ? '网格视图不使用材质光照'
                    : {
                        snip3d: 'Snip3D · 默认光照',
                        blender: 'Blender · 灯光跟随视角',
                        fusion: 'Autodesk Fusion · 固定摄影棚环境光',
                        moonlight: '月光森林 · 银色月光透过枝叶投下斑驳光影',
                      }[lighting]
                }
              >
                <Sun size={16} aria-hidden="true" />
                <select
                  aria-label="光照"
                  disabled={mode === '网格'}
                  value={lighting}
                  onChange={(e) => {
                    setLighting(e.target.value)
                    e.target.blur()
                  }}
                >
                  <option value="snip3d">Snip3D</option>
                  <option value="blender">Blender</option>
                  <option value="fusion">Autodesk Fusion</option>
                  <option value="moonlight">月光森林</option>
                </select>
              </label>
            </div>
          </div>
          <div className="view-info">
            <div className="budget">
              <span
                style={{ color: tri > 1000000 ? '#ff7777' : tri > 250000 ? '#f7bc5d' : 'var(--accent)' }}
              >
                ● {fmt(tri)}
              </span>{' '}
              三角面
              <br />
              {stats.calls} Draw Calls
              <br />
              GLB ≈ {((tri * (compress ? 12 : 36)) / 1048576).toFixed(2)} MB
            </div>
            <HistoryPanel history={history} locked={locked} jump={jump} />
          </div>
          {clip && (
            <div className="clipping floating">
              <div className="bar">
                剖切箱
                {clipHandle != null && (
                  <small style={{ color: axisColors[clipHandle % 3] }}>
                    {'XYZ'[clipHandle % 3]}
                    {clipHandle < 3 ? '下限' : '上限'} {clip[clipHandle]}%
                  </small>
                )}
                <Icon label="关闭剖切" icon={X} onClick={closeClip} />
              </div>
              {['X', 'Y', 'Z'].map((a, i) => (
                <div className="row" key={a}>
                  <span style={{ color: axisColors[i] }}>{a}</span>
                  {[i, i + 3].map((j) => (
                    <input
                      key={j}
                      aria-label={a + (j < 3 ? '下限' : '上限')}
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={clip[j]}
                      aria-valuetext={clip[j] + '%'}
                      style={{ accentColor: axisColors[i] }}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !e.isPrimary) return
                        e.currentTarget.setPointerCapture(e.pointerId)
                        setClipHandle(j)
                      }}
                      onPointerUp={() => releaseClip(j)}
                      onPointerCancel={() => releaseClip(j)}
                      onLostPointerCapture={() => releaseClip(j)}
                      onKeyDown={(e) => {
                        if (/^(Arrow|Page|Home|End)/.test(e.key)) setClipHandle(j)
                      }}
                      onKeyUp={(e) => {
                        if (/^(Arrow|Page|Home|End)/.test(e.key)) releaseClip(j)
                      }}
                      onBlur={() => releaseClip(j)}
                      onChange={(e) => {
                        const value = +e.target.value,
                          next = clip.slice()
                        next[j] = j < 3 ? Math.min(value, next[i + 3]) : Math.max(value, next[i])
                        setSection({ enabled: true, limits: next })
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
          {!rightOpen && <div className="compact-preview">{previewPanel}</div>}
          <div className="dock">
            <div className="floating quick">
              <Icon
                label="点选"
                icon={MousePointer2}
                active={tool === '点选'}
                onClick={() => setTool('点选')}
              />
              <Icon
                label="框选"
                icon={SquareDashed}
                active={tool === '框选'}
                onClick={() => setTool('框选')}
              />
              <Icon
                label="剖切箱"
                icon={ScanLine}
                active={clip}
                onClick={() => (clip ? closeClip() : setSection({ ...section, enabled: true }))}
              />
              <Icon
                label="隐藏选中"
                icon={EyeOff}
                disabled={!selection.length || locked}
                onClick={() => visibility('hide')}
              />
              <Icon
                label="孤立显示"
                icon={Focus}
                disabled={!chosen.length || locked}
                onClick={() => visibility('isolate')}
              />
            </div>
            <div className="floating trims">
              {actions.map(([a, I]) => (
                <button key={a} className={trim === a ? 'on' : ''} onClick={() => start(a)}>
                  <I size={17} />
                  {a}
                </button>
              ))}
            </div>
          </div>
        </div>
        <aside className="right" id="properties-panel" aria-label="属性与导出" hidden={!rightOpen}>
          <div className="inspect" key={trim}>
            {previewPanel}
            <div className="bar">
              <strong>
                <SlidersHorizontal />
                属性
              </strong>
              <small>{chosen.length ? chosen.length + ' 个零件' : ''}</small>
            </div>
            {!primary ? (
              <p className="hint">在视口或装配树中选择零件，查看并修改属性。</p>
            ) : (
              <fieldset disabled={locked}>
                {selection.length === 1 ? (
                  <label>
                    名称
                    <Field
                      value={primary.name}
                      onSave={(name) => edit(new Set(selection), { name }, '重命名')}
                    />
                  </label>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      try {
                        const rx = new RegExp(e.target.pattern.value, 'g'),
                          to = e.target.replacement.value
                        change(
                          '批量重命名',
                          nodes.map((n) =>
                            selection.includes(n.id)
                              ? { ...n, name: n.name.replace(rx, to).trim() || n.name }
                              : n,
                          ),
                        )
                      } catch {
                        alert('正则表达式无效')
                      }
                    }}
                  >
                    <input name="pattern" placeholder="正则表达式" required />
                    <input name="replacement" placeholder="替换为" />
                    <button>批量重命名</button>
                  </form>
                )}
                {chosen.length > 0 && mode !== '网格' && (
                  <>
                    <label>
                      颜色
                      <div className="row">
                        <input
                          type="color"
                          value={chosen[0].color}
                          onChange={(e) => edit(selected, { color: e.target.value }, '修改颜色')}
                        />
                        <Field
                          value={chosen[0].color}
                          onSave={(color) =>
                            /^#[a-f0-9]{6}$/i.test(color)
                              ? edit(selected, { color }, '修改颜色')
                              : alert('请输入 #RRGGBB 颜色值')
                          }
                        />
                      </div>
                    </label>
                    <label>
                      材质
                      <select
                        value={chosen[0].material}
                        onChange={(e) =>
                          edit(
                            selected,
                            {
                              material: e.target.value,
                              opacity: undefined,
                              metalness: undefined,
                              roughness: undefined,
                            },
                            '修改材质',
                          )
                        }
                      >
                        {Object.keys(materials).map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                    {surfaceFields.map(surfaceSlider)}
                  </>
                )}
                {chosen.length > 0 && (
                  <button className="danger" onClick={() => remove(selected)}>
                    <Trash2 size={15} />
                    删除选中
                  </button>
                )}
              </fieldset>
            )}
          </div>
          <div className="export">
            <div className="switch">
              {['GLB', 'STEP', 'STL'].map((f) => (
                <button className={format === f ? 'on' : ''} key={f} onClick={() => setFormat(f)}>
                  {f}
                </button>
              ))}
            </div>
            {format === 'GLB' ? (
              <div className="row">
                <label>
                  <input type="checkbox" checked={compress} onChange={() => setCompress(!compress)} />
                  Meshopt
                </label>
                <label>
                  <input type="checkbox" checked={hierarchy} onChange={() => setHierarchy(!hierarchy)} />
                  保留层级
                </label>
              </div>
            ) : (
              <small>
                {format === 'STEP'
                  ? '优先保留原曲面。修面或复杂装配可能导出三角曲面。'
                  : '二进制三角网格 · 单位 mm'}
              </small>
            )}
            <button className="primary" disabled={locked} onClick={download}>
              <Download size={17} />
              导出 {format}
            </button>
          </div>
        </aside>
      </div>
      <footer>
        <span>{status}</span>
        <span className="nav-hint" title={profiles[profile].keys}>
          {inputMode === 'trackpad' ? profiles[profile].trackpad : profiles[profile].mouse}
        </span>
        <label className="nav-input">
          操作
          <select
            aria-label="操作模式"
            value={profile}
            onChange={(e) => {
              setProfile(e.target.value)
              e.target.blur()
            }}
          >
            {Object.entries(profiles).map(([id, item]) => (
              <option key={id} value={id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="nav-input">
          设备
          <select
            aria-label="导航设备"
            value={inputMode}
            onChange={(e) => {
              setInputMode(e.target.value)
              e.target.blur()
            }}
          >
            <option value="auto">自动识别</option>
            <option value="mouse">鼠标</option>
            <option value="trackpad">触控板</option>
          </select>
        </label>
        <span>单位 mm</span>
      </footer>
    </div>
  )
}
