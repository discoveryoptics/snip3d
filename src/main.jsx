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
  Trash2,
  Box,
  X,
  Clock3,
  LoaderCircle,
  Keyboard,
  Mouse,
} from 'lucide-react'
import { usePreference } from './preferences'
import { profiles } from './profiles'
import { version } from '../package.json'
import { load, samples } from './load'
import { recent, restore, deleteCachedModel, readBackground, saveBackground } from './storage'
import { formatSize } from './usage.js'
import { fmt, structure, qualityNames, importQuality } from './model'
import logo from './logo.svg'
import './style.css'

export function Brand({ onClick }) {
  return (
    <button className="brand" onClick={onClick} title="返回启动台">
      <img src={logo} width="33" height="35" alt="" />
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

function DeleteDialog({ card, close, remove }) {
  const dialog = useRef()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    dialog.current.showModal()
  }, [])
  async function confirmDelete() {
    setPending(true)
    setFailed(false)
    try {
      await remove(card.id)
      dialog.current.close()
    } catch {
      setFailed(true)
      setPending(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="delete-dialog"
      aria-labelledby="delete-title"
      aria-describedby="delete-note"
      onClose={close}
      onCancel={(event) => {
        if (pending) event.preventDefault()
      }}
    >
      <h1 id="delete-title">删除本地缓存？</h1>
      <div className="delete-model">
        <img src={card.thumbnail} alt="" />
        <div>
          <strong>{card.name}</strong>
          <small>{card.bytes == null ? '占用未知' : '预计释放 ' + formatSize(card.bytes)}</small>
        </div>
      </div>
      <p id="delete-note">
        此模型的本地缓存和编辑历史将被永久删除。原始文件、其他模型和共用背景不受影响。
      </p>
      {failed && <p role="alert">删除失败，缓存已保留，请重试。</p>}
      <form method="dialog">
        <button autoFocus disabled={pending}>
          取消
        </button>
        <button type="button" disabled={pending} onClick={confirmDelete}>
          {pending ? '正在删除…' : '确认删除'}
        </button>
      </form>
    </dialog>
  )
}

const qualityHints = [
  '适合快速预览大模型',
  '平衡速度和细节',
  '曲面更平滑',
  '细节最多，耗时和内存占用较高',
]

function Launch({ open, guide, records, imageSize, remove, quality, setQuality }) {
  const [deleting, setDeleting] = useState(null)
  const total = records.reduce((sum, card) => sum + (card.bytes ?? 0), imageSize)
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
          <div>
            <h1>打开模型</h1>
            <p>导入 STEP 文件，开始编辑与轻量化</p>
          </div>
          <div className="import-quality" role="group" aria-label="导入质量">
            <span>导入质量</span>
            <div>
              {qualityNames.map((name, index) => (
                <button
                  key={name}
                  aria-pressed={quality === index}
                  onClick={() => setQuality(index)}
                  title={qualityHints[index]}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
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
          <span
            className="cache-total"
            aria-live="polite"
            title="含源文件、网格、编辑历史、缩略图和共用背景图片的估算大小"
          >
            {records.length} 个模型{imageSize > 0 && ' · 背景 ' + formatSize(imageSize)} · 缓存共约{' '}
            <b>{formatSize(total)}</b>
          </span>
        </div>
        {records.length ? (
          <div className="cards">
            {records.map((r) => (
              <div className="model-card" key={r.id}>
                <button className="open-model" onClick={() => open({ restore: r.id })}>
                  <img width="300" height="180" loading="lazy" src={r.thumbnail} alt="" />
                  <strong className="ellipsis" title={r.name}>
                    {r.name}
                  </strong>
                  <small>
                    <span className="cache-size">
                      {r.bytes == null ? '占用未知' : formatSize(r.bytes)}
                    </span>
                    {fmt(r.triangles)} 三角面
                  </small>
                  <small>
                    {new Date(r.time).toLocaleDateString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {' · ' + qualityNames[importQuality(r)]}
                  </small>
                </button>
                <button
                  className="delete-cache"
                  aria-label={'删除本地缓存 ' + r.name}
                  title="删除本地缓存"
                  aria-haspopup="dialog"
                  onClick={() => setDeleting(r)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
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
        <small>Snip3D &nbsp; v{version}</small>
      </footer>
      {deleting && <DeleteDialog card={deleting} remove={remove} close={() => setDeleting(null)} />}
    </div>
  )
}

function Guide({ close, profile }) {
  const controls = profiles[profile]
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog ref={ref} onClose={close}>
      <div className="row">
        <h2>
          使用指南 <small className="guide-version">v{version}</small>
        </h2>
        <button title="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <h3>
        <FolderOpen />
        打开模型
      </h3>
      <p>
        先在启动页选择导入质量，默认「标准」。大模型可用「粗略」快速预览，「精细」和「极致」使曲面更平滑，也会增加内存占用。
        拖入 STEP / STP
        文件，或粘贴允许跨域下载的直链。点击示例可以直接体验。项目自动保存在本浏览器中，不按数量清理。点击「最近编辑」卡片上的垃圾桶可删除该模型的缓存和编辑历史，原始文件不受影响。
      </p>
      <h3>
        <Mouse />
        视口与选择 · {controls.name}
      </h3>
      <p>
        在编辑器底部选择操作模式和设备。默认使用 Blender，切换后会在此浏览器中记住选择。
        左键点选或拖动框选，Shift 增减选中项，单击右键打开菜单。滚轮缩放，Alt + 左键可代替中键。
      </p>
      <p>
        {controls.mouse}
        <br />
        {controls.trackpad}
        <br />
        {controls.keys}。
      </p>
      <h3>视口光照与操作历史</h3>
      <p>
        在标准视角旁的太阳图标处选择光照。Snip3D 为原有光照，Blender 让工作室灯跟随视角，Autodesk Fusion
        模拟固定的摄影棚环境光。「月光森林」的光源和枝影相对视口固定，转动模型时，银色光斑会扫过模型表面。切换光照不会修改材质或导出文件。
      </p>
      <p>
        网格模式下整个模型呈半透明。亮线显示表面网格，淡线显示背面和内部结构。切回材质模式即可查看原有外观。
      </p>
      <p>
        顶栏的左右面板按钮分别控制装配结构和属性与导出。视口右上角的「操作历史」默认收起，展开后可点击记录回到对应步骤。
      </p>
      <p>点击顶栏的「沉浸显示」隐藏所有界面元素。拖动可旋转模型，按 Esc 或双击视口恢复原布局。</p>
      <h3>背景与剖切</h3>
      <p>
        点击视口上方的背景按钮，选择纯黑、虚空或本地图片。剖切箱各轴初始范围为 0% 至
        100%，开关和范围按模型单独保存。拖动 X、Y、Z
        的上下限滑块可预览延伸至视口边缘的切割面。不透明度为 30%，松开后切割面消失，保留剖切结果。
      </p>
      <h3>正交视角</h3>
      <p>
        数字键或小键盘 1 前视、3 右视、7 俯视。加 Shift 切到后视、左视、仰视。5
        切换正交与透视，左下角坐标系同步切换，透视时轴端近大远小。9 翻转，2 / 4 / 6 / 8 旋转，+ / −
        缩放。
      </p>
      <h3>
        <Box />
        修剪与导出
      </h3>
      <p>
        双击树节点改名，拖到装配体调整层级。选中零件后可在属性中调整金属度、粗糙度和透明度。
        金属度越高，反射越接近金属。粗糙度越低，高光越集中。透明度为 100% 时完全透明。
        更换材质会套用新预设的默认值。GLB 保留这些参数。
      </p>
      <p>
        留壳和去壳根据外部可见性筛选，去零按尺寸筛选。预览时按 Shift
        点选可排除误选。修面可删除面或更改网格精度，删面不会自动补洞。仅导出可见零件，剖切只影响预览。
      </p>
      <h3>
        <Keyboard />
        快捷键
      </h3>
      <p>
        Home 显示全部　. 聚焦选中　{profile === 'solidworks' ? 'Ctrl + 7' : 'F'} 等轴测　B 框选
        <br />A 全选　Alt + A 取消选择　X / Delete 删除　Esc 退出
        <br />H 隐藏　Shift + H 孤立　Alt + H 全部显示
        <br />⌘ / Ctrl + Z 撤销　⌘ / Ctrl + Shift + Z 重做
      </p>
    </dialog>
  )
}

function ImportPreview({ meshes, drawCount, lighting, profile, inputMode }) {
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
        drawCount: model.current.drawCount,
        mode: '材质',
        lighting,
        profile,
        inputMode,
        selected: new Set(),
        faces: new Set(),
        hidden: new Set(),
      })
    }
    model.current.update = update
    return () => {
      active = false
      scene.current?.destroy()
    }
  }, [])
  useEffect(() => {
    model.current.meshes = meshes
    model.current.drawCount = drawCount
    if (scene.current) model.current.update()
  }, [meshes, drawCount])
  return <div className="import-preview" ref={host} aria-label="已导入零件预览" />
}

function Progress({ busy, cancel, lighting, profile, inputMode, quality }) {
  const { title, value, stats, stage, started, preview, drawCount, importing } = busy
  const dialog = useRef()
  useEffect(() => {
    dialog.current.showModal()
  }, [])
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 500)
    return () => clearInterval(timer)
  }, [started])
  return (
    <dialog ref={dialog} className="shade" aria-labelledby="job-title" onCancel={cancel}>
      <section className={importing || stats ? 'batch-progress' : ''}>
        {preview?.length > 0 ? (
          <ImportPreview
            lighting={lighting}
            profile={profile}
            inputMode={inputMode}
            key={!!stats.display}
            meshes={preview}
            drawCount={drawCount}
          />
        ) : (
          importing && (
            <div className="import-preview waiting">
              <Box size={45} strokeWidth={1.25} />
              <span>等待首批网格</span>
            </div>
          )
        )}
        <div className="row job-line">
          <LoaderCircle className="spin" size={18} />
          <strong id="job-title" aria-live="polite">
            {stage || title}
            {importing && ' · ' + qualityNames[quality]}
          </strong>
          <span>
            {stats && Math.round(value) + '% · '}
            {elapsed} 秒
          </span>
        </div>
        <progress
          aria-labelledby="job-title"
          value={importing && !stats ? undefined : value}
          max="100"
        />
        {(stats || importing) && (
          <div className="import-stats">
            <span>
              {stats?.display ? '显示分块' : '批次'} {stats?.done ?? 0} / {stats?.batches ?? '…'}
            </span>
            <span>
              零件 {stats?.parts ?? 0} / {stats?.total ?? '…'}
            </span>
            <span>{fmt(stats?.triangles ?? 0)} 三角形</span>
          </div>
        )}
        {stats?.retries > 0 && <small>已缩小批次重试 {stats.retries} 次</small>}
        <button onClick={cancel}>取消</button>
      </section>
    </dialog>
  )
}

function App() {
  const [quality, setQuality] = useState(1)
  const [profile, setProfile] = usePreference('profile', Object.keys(profiles))
  const [inputMode, setInputMode] = usePreference('navigation', ['auto', 'trackpad', 'mouse'])
  const [lighting, setLighting] = usePreference('lighting', [
    'snip3d',
    'blender',
    'fusion',
    'moonlight',
  ])
  const [project, setProject] = useState(),
    [records, setRecords] = useState([]),
    [help, setHelp] = useState(false)
  const [background, setBackground] = useState({ kind: 'black' })
  const [imageSize, setImageSize] = useState(0)
  useEffect(() => {
    readBackground()
      .then((saved) => {
        if (saved) {
          setBackground(saved)
          setImageSize(saved.file?.size ?? 0)
        }
      })
      .catch(() => {})
  }, [])
  function changeBackground(next) {
    setBackground(next)
    saveBackground(next)
      .then(() => setImageSize(next.file?.size ?? 0))
      .catch(() => setError('无法保存背景，当前设置仅在本次打开期间有效。'))
  }
  const [busy, setBusy] = useState(null),
    [error, setError] = useState(''),
    abort = useRef()
  async function remove(id) {
    const cleaned = await deleteCachedModel(id)
    setRecords((items) => items.filter((item) => item.id !== id))
    if (!cleaned) setError('已移除模型记录，但浏览器未能清理对应的缓存文件。')
  }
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
  async function run(title, task, importing = false) {
    const job = new AbortController()
    abort.current = job
    const started = performance.now()
    const progress = (value, details) => {
      if (!job.signal.aborted) setBusy({ title, value, started, importing, ...details })
    }
    progress(5)
    try {
      await task(progress, job.signal)
    } catch (e) {
      if (!job.signal.aborted) setError(e.message || '操作失败，请重试。')
      job.abort()
    } finally {
      if (abort.current === job) setBusy(null)
    }
  }
  function open(input) {
    run(
      input.restore ? '正在恢复模型' : '正在读取文件',
      async (progress, signal) => {
        const [data, { Editor }] = await Promise.all([
          input.restore ? restore(input.restore) : load(input, progress, signal, quality),
          import('./editor'),
          // Fetch the preview entry before the first mesh arrives. A cold
          // network request at that point can outlast the entire preview.
          !input.restore && import('./scene'),
        ])
        if (!signal.aborted) setProject({ ...data, Editor })
      },
      !input.restore,
    )
  }
  const common = { guide: () => setHelp(true), alert: setError, run }
  return (
    <>
      {project ? (
        <project.Editor
          key={project.model.id}
          profile={profile}
          setProfile={setProfile}
          inputMode={inputMode}
          setInputMode={setInputMode}
          lighting={lighting}
          setLighting={setLighting}
          background={background}
          changeBackground={changeBackground}
          {...project}
          {...common}
          home={() => setProject(null)}
        />
      ) : (
        <Launch
          imageSize={imageSize}
          open={open}
          records={records}
          remove={remove}
          quality={quality}
          setQuality={setQuality}
          {...common}
        />
      )}
      {help && <Guide profile={profile} close={() => setHelp(false)} />}
      {busy && (
        <Progress
          quality={quality}
          lighting={lighting}
          profile={profile}
          inputMode={inputMode}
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
