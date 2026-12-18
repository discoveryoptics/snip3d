import { previewQueue, previewSteps } from './preview'
import { mergeStep } from './step'
import { structure } from './model'
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const inline = window.snipAssets
export const samples = [
  ['planet', '行星减速器'],
  ['motor', '伺服电机'],
  ['bearing', '滚珠轴承'],
].map(([key, title]) => ({
  key,
  title,
  img: inline ? 'data:image/png;base64,' + inline[key + '.png'] : key + '.png',
}))
async function resource(path) {
  if (inline) return bytes(inline[path]).buffer
  const response = await fetch(path)
  if (!response.ok) throw Error('加载失败，请检查网络或文件地址。')
  return response.arrayBuffer()
}
export async function parse(source, quality, progress, signal, progressive = true) {
  const wasm = await resource('occt-import-js.wasm')
  signal.throwIfAborted()
  progress(20, { stage: '正在检查装配结构' })
  const workers = new Set(),
    urls = new Map(),
    chunks = new Map()
  const preview = [],
    queue = previewQueue(progress, signal)
  function spawn(file) {
    if (!urls.has(file))
      urls.set(
        file,
        inline
          ? URL.createObjectURL(new Blob([bytes(inline[file])], { type: 'text/javascript' }))
          : file,
      )
    const worker = new Worker(urls.get(file))
    workers.add(worker)
    return worker
  }
  const planner = spawn('planner.js')
  let abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      planner.onerror = () => reject(Error('装配分析失败，请重新打开页面。'))
      planner.onmessage = ({ data }) => {
        if (signal.aborted) return
        if (data.error) return reject(Error(data.error))
        if (data.finished) {
          queue
            .finish()
            .then(() => resolve(mergeStep(chunks)))
            .catch(reject)
          return
        }
        if (data.stats) {
          const stats = data.stats
          queue.schedule({
            stats,
            preview: preview.slice(0, stats.parts),
            stage: stats.done === stats.batches ? '正在合并装配' : '正在分批解析',
          })
          return
        }
        const { source, key, expected } = data
        let job
        try {
          job = spawn('worker.js')
        } catch (error) {
          reject(error)
          return
        }
        function finish(result) {
          if (!workers.delete(job)) return
          job.terminate()
          planner.postMessage({ key, ...result })
        }
        job.onerror = () => finish({ error: '几何引擎运行失败，请重新打开页面。' })
        job.onmessage = ({ data }) => {
          if (data.progress) {
            if (!expected)
              progress(data.progress, {
                stage: data.progress > 80 ? '正在整理网格' : '正在生成三角网格',
              })
            return
          }
          if (data.error) return finish({ error: data.error })
          if (expected && data.meshes.length !== expected)
            return finish({ error: '分批解析零件数量不符，已停止导入。' })
          if (!expected) chunks.clear()
          chunks.set(key, data)
          if (expected) for (const m of data.meshes) preview.push(m)
          else
            for (const step of previewSteps(data.meshes))
              queue.schedule({ ...step, stage: '正在分块显示' })
          finish({ triangles: data.meshes.reduce((n, m) => n + m.t.length / 3, 0) })
        }
        job.postMessage({ wasm, source, quality }, [source])
      }
      const parallel = navigator.hardwareConcurrency >= 4 && (navigator.deviceMemory ?? 8) > 4 ? 2 : 1
      planner.postMessage({ source, parallel, progressive })
    })
  } finally {
    signal.removeEventListener('abort', abort)
    for (const worker of workers) worker.terminate()
    if (inline) for (const url of urls.values()) URL.revokeObjectURL(url)
  }
}
export async function load(input, progress, signal, quality = 1) {
  let name, source, labels
  if (input instanceof File) {
    if (!/\.ste?p$/i.test(input.name)) throw Error('请选择 .step 或 .stp 文件')
    name = input.name
    source = await input.arrayBuffer()
  } else if (typeof input === 'string') {
    const url = new URL(input)
    if (!/^https?:$/.test(url.protocol)) throw Error('仅支持 HTTP 或 HTTPS 链接')
    name = decodeURIComponent(url.pathname.split('/').pop()) || '模型.step'
    const response = await fetch(url, { signal }).catch((e) => {
      if (signal.aborted) throw e
      throw Error('下载失败，请检查链接和服务器的跨域访问设置。')
    })
    if (!response.ok) throw Error('下载失败，HTTP ' + response.status)
    source = await response.arrayBuffer()
  } else {
    name = input.title + '.step'
    source = await resource(input.key + '.step')
    labels = JSON.parse(new TextDecoder().decode(await resource(input.key + '.json')))
  }
  progress(15)
  if (!new TextDecoder().decode(source.slice(0, 4096)).includes('ISO-10303-21'))
    throw Error('未识别到 STEP 文件头，请检查文件或链接。')
  const data = await parse(source, quality, progress, signal)
  const nodes = structure(data, labels, name)
  return {
    model: {
      id: crypto.randomUUID?.() || crypto.getRandomValues(new Uint32Array(4)).join('-'),
      source,
      quality,
      progressive: true,
      name,
      meshes: data.meshes,
      levels: {},
    },
    history: { steps: [{ title: '导入模型', nodes }], at: 0 },
  }
}
