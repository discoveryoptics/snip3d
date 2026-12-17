import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ShieldCheck,
  CircleHelp,
  FolderOpen,
  Link2,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  History,
  Box,
  X,
  Clock3,
  LoaderCircle,
  Keyboard,
  Mouse,
} from 'lucide-react'
import { load, samples } from './load'
import { recent, restore } from './storage'
import { fmt, structure } from './model'
import './style.css'

export function Brand({ onClick }) {
  return (
    <button className="brand" onClick={onClick} title="返回启动台">
      <svg viewBox="0 0 36 38" width="33" height="35" aria-hidden="true">
        <path fill="#79f2c2" d="M18 1 34 10 25 15 9 6Z M6 8 22 17 17 20 1 11Z" />
        <path fill="#35c894" d="M1 14 16 23 16 37 1 28Z" />
        <path fill="#60e8b0" d="M19 23 34 14 34 21 19 30Z M19 33 34 24 34 28 19 37Z" />
      </svg>
      Snip3D<span>剪模</span>
    </button>
  )
}

function Artwork() {
  return (
    <svg className="art" width="142" height="112" viewBox="0 0 142 112" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="rear" x2=".8" y2="1">
          <stop stopColor="#49a787" />
          <stop offset="1" stopColor="#1b433b" />
        </linearGradient>
        <linearGradient id="front" x2=".18" y2="1">
          <stop stopColor="#64eec0" />
          <stop offset="1" stopColor="#19ae81" />
        </linearGradient>
        <linearGradient id="paper" x2=".2" y2="1">
          <stop stopColor="#eafff8" />
          <stop offset="1" stopColor="#6bbba9" />
        </linearGradient>
      </defs>
      <g transform="rotate(-8 70 55)">
        <path
          d="M24 85V31Q24 24 31 24H55L64 33H105Q110 33 110 39V84Q110 92 103 92H31Q24 92 24 85Z"
          fill="url(#rear)"
          stroke="#6ce9b7"
        />
        <g transform="rotate(17 74 65)">
          <rect x="52" y="19" width="51" height="63" rx="5" fill="url(#paper)" stroke="#defff2" />
          <path
            d="m77 28 11 6v12l-11 6-11-6V34zM66 34l11 6 11-6M77 40v12"
            stroke="#27896e"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </g>
        <path
          d="M25 85 33 51Q34 46 40 46H118Q124 46 122 53L113 86Q112 92 105 92H31Q24 92 25 85Z"
          fill="url(#front)"
          stroke="#8cf7cc"
        />
        <path
          d="M72 78 76 59M65 67 76 59 83 67"
          stroke="#f2fffa"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}

function Launch({ open, guide, records }) {
  const picker = useRef(),
    [over, setOver] = useState(false),
    [url, setUrl] = useState(''),
    [slide, setSlide] = useState(0)
  const sample = samples[slide]
  function choose() {
    picker.current.click()
  }
  return (
    <div
      className="launch"
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files.length) open(e.dataTransfer.files[0])
      }}
    >
      <header>
        <Brand onClick={() => setSlide(0)} />
        <div className="row">
          <span className="local">
            <i />
            本地模式
          </span>
          <button className="guide" onClick={guide}>
            <CircleHelp size={17} />
            使用指南
          </button>
        </div>
      </header>
      <main>
        <div className="intro">
          <h1>打开模型</h1>
          <p>导入 STEP 文件，开始编辑与轻量化</p>
        </div>
        <div className="launch-grid">
          <div className="import">
            <div className={'drop ' + (over ? 'over' : '')} onClick={choose}>
              <input
                type="file"
                hidden
                accept=".step,.stp"
                ref={picker}
                onChange={(e) => {
                  if (e.target.files.length) open(e.target.files[0])
                  e.target.value = ''
                }}
              />
              <Artwork />
              <h2>{over ? '松开以导入模型' : '拖拽 STEP 文件到这里'}</h2>
              <p>支持 .step 和 .stp 格式</p>
              <button className="primary browse">
                <FolderOpen size={18} />
                选择文件
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                open(url.trim())
              }}
            >
              <Link2 size={19} />
              <input
                aria-label="STEP 文件链接"
                placeholder="粘贴 STEP 文件链接"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                type="url"
                required
              />
              <button disabled={!url.trim()}>
                导入
                <ArrowRight size={16} />
              </button>
            </form>
          </div>
          <section className="sample">
            <div className="sample-heading">
              <span>
                <Box size={16} />
                示例模型
              </span>
              <small>
                0{slide + 1} <b>/</b> 03
              </small>
            </div>
            <button className="preview" onClick={() => open(sample)} aria-label={'打开' + sample.title}>
              <img
                key={sample.key}
                src={sample.img}
                alt={sample.title}
                width="960"
                height="840"
                fetchPriority="high"
              />
            </button>
            <div className="sample-footer">
              <button onClick={() => open(sample)}>
                <strong>{sample.title}</strong>
                <span>
                  打开示例 <ArrowUpRight size={16} />
                </span>
              </button>
              <div className="row">
                <button title="上一个示例" onClick={() => setSlide((slide + 2) % 3)}>
                  <ChevronLeft />
                </button>
                <button title="下一个示例" onClick={() => setSlide((slide + 1) % 3)}>
                  <ChevronRight />
                </button>
              </div>
            </div>
          </section>
        </div>
        <div className="recent-title">
          <h2>
            <History size={20} />
            最近编辑
          </h2>
          <span>仅保留最近 5 个模型</span>
        </div>
        {records.length ? (
          <div className="cards">
            {records.map((r) => (
              <button key={r.id} onClick={() => open({ restore: r.id })}>
                <img width="300" height="180" src={r.thumbnail} alt="" />
                <strong className="ellipsis" title={r.name}>
                  {r.name}
                </strong>
                <small>
                  {fmt(r.triangles)} 三角面 ·{' '}
                  {new Date(r.time).toLocaleDateString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
              </button>
            ))}
          </div>
        ) : (
          <div className="empty">
            <Clock3 size={21} />
            暂无编辑记录
          </div>
        )}
      </main>
      <footer>
        <span>
          <ShieldCheck size={16} />
          模型仅在本地浏览器中处理
        </span>
        <small>Snip3D &nbsp; v0.0.2</small>
      </footer>
    </div>
  )
}

function Guide({ close }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog ref={ref} onClose={close}>
      <div className="row">
        <h2>使用指南</h2>
        <button title="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <h3>
        <FolderOpen />
        打开模型
      </h3>
      <p>
        拖入 STEP / STP 文件，或粘贴允许跨域下载的直链。点击示例可以直接体验。最近 5
        份项目自动保存在本浏览器中。
      </p>
      <h3>
        <Mouse />
        视口与选择
      </h3>
      <p>
        左键拖动可自由旋转并连续翻转，右键拖动平移，滚轮缩放。按 F 恢复默认视角。按住 Shift
        点选多个零件。双击树节点改名，拖到装配体调整层级。
      </p>
      <h3>
        <Box />
        修剪与导出
      </h3>
      <p>
        留壳和去壳根据外部可见性筛选，去零按尺寸筛选。预览时按 Shift
        点选可排除误选。修面可删除面或更改网格精度，删面不会自动补洞。仅导出可见零件，剖切只影响预览。
      </p>
      <h3>
        <Keyboard />
        快捷键
      </h3>
      <p>
        F 适应视口　Delete 删除　Esc 取消
        <br />⌘ / Ctrl + Z 撤销　⌘ / Ctrl + Shift + Z 重做
      </p>
    </dialog>
  )
}

function ImportPreview({ meshes }) {
  const host = useRef(),
    scene = useRef(),
    model = useRef({ meshes: [] })
  useEffect(() => {
    let active = true
    import('./scene').then(({ createScene }) => {
      if (!active) return
      scene.current = createScene(
        host.current,
        model.current,
        () => {},
        () => {},
      )
      update()
    })
    function update() {
      const meshes = model.current.meshes
      const root = { meshes: meshes.map((_, i) => i), children: [] }
      const nodes = structure({ root, meshes }, null, '导入预览')
      scene.current.update({
        nodes,
        mode: '材质',
        selected: new Set(),
        faces: new Set(),
        hidden: new Set(),
      })
      scene.current.fit()
    }
    model.current.update = update
    return () => {
      active = false
      scene.current?.destroy()
    }
  }, [])
  useEffect(() => {
    model.current.meshes = meshes
    if (scene.current) model.current.update()
  }, [meshes])
  return <div className="import-preview" ref={host} aria-label="已导入零件预览" />
}

function Progress({ busy, cancel }) {
  const { title, value, stats, stage, started, preview } = busy
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 500)
    return () => clearInterval(timer)
  }, [started])
  return (
    <div className="shade">
      <section role="status" className={stats ? 'batch-progress' : ''}>
        {preview?.length > 0 && <ImportPreview meshes={preview} />}
        <div className="row">
          <LoaderCircle className="spin" size={18} />
          {stage || title} · {elapsed} 秒
        </div>
        {stats && (
          <>
            <div className="import-stats">
              <span>
                批次 {stats.done} / {stats.batches}
              </span>
              <span>
                零件 {stats.parts} / {stats.total}
              </span>
              <span>{fmt(stats.triangles)} 三角形</span>
            </div>
            {stats.retries > 0 && <small>已缩小批次重试 {stats.retries} 次</small>}
          </>
        )}
        <progress value={stats ? stats.parts : value} max={stats ? stats.total : 100} />
        <button onClick={cancel}>取消</button>
      </section>
    </div>
  )
}

function App() {
  const [project, setProject] = useState(),
    [records, setRecords] = useState([]),
    [help, setHelp] = useState(false)
  const [busy, setBusy] = useState(null),
    [error, setError] = useState(''),
    abort = useRef()
  useEffect(() => {
    if (!project)
      recent()
        .then(setRecords)
        .catch(() => setError('浏览器存储不可用，无法恢复最近记录。'))
  }, [project])
  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(''), 5500)
      return () => clearTimeout(timer)
    }
  }, [error])
  async function run(title, task) {
    const job = new AbortController()
    abort.current = job
    const started = performance.now()
    const progress = (value, details) => {
      if (!job.signal.aborted) setBusy({ title, value, started, ...details })
    }
    progress(5)
    try {
      await task(progress, job.signal)
    } catch (e) {
      if (!job.signal.aborted) setError(e.message || '操作失败，请重试。')
    } finally {
      if (abort.current === job) setBusy(null)
    }
  }
  function open(input) {
    run('正在打开模型', async (progress, signal) => {
      const [data, { Editor }] = await Promise.all([
        input.restore ? restore(input.restore) : load(input, progress, signal),
        import('./editor'),
      ])
      if (!signal.aborted) setProject({ ...data, Editor })
    })
  }
  const common = { guide: () => setHelp(true), alert: setError, run }
  return (
    <>
      {project ? (
        <project.Editor {...project} {...common} home={() => setProject(null)} />
      ) : (
        <Launch open={open} records={records} {...common} />
      )}
      {help && <Guide close={() => setHelp(false)} />}
      {busy && (
        <Progress
          busy={busy}
          cancel={() => {
            abort.current.abort()
            setBusy(null)
          }}
        />
      )}
      {error && (
        <button role="alert" className="toast" onClick={() => setError('')}>
          {error}
          <X size={16} />
        </button>
      )}
    </>
  )
}
createRoot(document.getElementById('app')).render(<App />)
