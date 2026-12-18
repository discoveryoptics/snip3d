import { cacheSize, modelSize } from './usage.js'
const keys = ['recents', 'models', 'histories', 'chunks']
const dbReady = new Promise((resolve, reject) => {
  const request = indexedDB.open('snip3d', 3)
  request.onupgradeneeded = () => {
    const db = request.result
    for (const key of [...keys, 'preferences'])
      if (!db.objectStoreNames.contains(key)) db.createObjectStore(key)
  }
  request.onsuccess = () => {
    const db = request.result
    db.onversionchange = () => db.close()
    resolve(db)
  }
  request.onerror = () => reject(request.error)
})
const result = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

const chunkSize = 8 * 1024 ** 2
let writes = Promise.resolve()
export async function recent() {
  await writes
  const db = await dbReady
  const tx = db.transaction(['recents', 'models', 'histories'])
  const cards = await result(tx.objectStore('recents').getAll())
  // Only old cards need a metadata lookup. No OPFS or chunk reads on launch.
  await Promise.all(
    cards
      .filter((card) => card.bytes == null)
      .map(async (card) => {
        const [record, history] = await Promise.all(
          ['models', 'histories'].map((key) => result(tx.objectStore(key).get(card.id))),
        )
        if (record && history) card.bytes = cacheSize(record, history, card)
      }),
  )
  return cards.sort((a, b) => b.time - a.time)
}

export async function readBackground() {
  const db = await dbReady
  return result(db.transaction('preferences').objectStore('preferences').get('background'))
}

export async function saveBackground(background) {
  const db = await dbReady
  return new Promise((resolve, reject) => {
    const tx = db.transaction('preferences', 'readwrite')
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
    tx.objectStore('preferences').put(background, 'background')
  })
}

function pack(model) {
  const pieces = [model.source]
  let offset = 0
  function segment(array) {
    const start = offset
    pieces.push(array)
    offset += array.byteLength
    return [start, array.length]
  }
  const describe = ({ p, n, t, ...meta }) => ({ ...meta, p: segment(p), n: segment(n), t: segment(t) })
  const record = {
    id: model.id,
    name: model.name,
    quality: model.quality,
    progressive: model.progressive,
    sourceSize: model.source.byteLength,
    meshes: model.meshes.map(describe),
    levels: {},
  }
  for (const [q, list] of Object.entries(model.levels)) record.levels[q] = list.map(describe)
  return { record, blob: new Blob(pieces) }
}

async function unpack(record, blob) {
  const { id, name, sourceSize, meshes, levels } = record
  const [source, buffer] = await Promise.all([
    blob.slice(0, sourceSize).arrayBuffer(),
    blob.slice(sourceSize).arrayBuffer(),
  ])
  for (const list of [meshes, ...Object.values(levels)])
    for (const m of list) {
      m.p = new Float32Array(buffer, ...m.p)
      m.n = new Float32Array(buffer, ...m.n)
      m.t = new Uint32Array(buffer, ...m.t)
    }
  return { id, name, source, meshes, levels, quality: record.quality, progressive: record.progressive }
}

async function directory() {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle('snip3d', { create: true })
}

async function removeFile(file) {
  if (!file) return true
  try {
    await (await directory()).removeEntry(file)
    return true
  } catch (error) {
    return error.name === 'NotFoundError'
  }
}

// Stage a new file before publishing its name. A failed transaction leaves the previous save intact.
async function stage(blob) {
  if (!navigator.storage?.getDirectory) return
  const file = crypto.getRandomValues(new Uint32Array(4)).join('-') + '.bin'
  try {
    const handle = await (await directory()).getFileHandle(file, { create: true })
    const stream = await handle.createWritable()
    try {
      await stream.write(blob)
      await stream.close()
    } catch (e) {
      await stream.abort().catch(() => {})
      throw e
    }
    return file
  } catch {
    await removeFile(file)
  }
}

function validate(model) {
  if (!model.meshes.length || model.meshes.some((m) => !m.p.length || !m.t.length))
    throw Error('模型包含空网格，请重新导入原始 STEP 文件。')
}

export async function restore(id) {
  await writes
  const db = await dbReady,
    tx = db.transaction(['models', 'histories', 'chunks'])
  const [record, history] = await Promise.all(
    ['models', 'histories'].map((k) => result(tx.objectStore(k).get(id))),
  )
  if (!record || !history) throw Error('此记录已失效')
  let model = record
  if (record.file) {
    const handle = await (await directory()).getFileHandle(record.file)
    model = await unpack(record, await handle.getFile())
  } else if (record.chunks) {
    const store = tx.objectStore('chunks')
    const blobs = await Promise.all(
      Array.from({ length: record.chunks }, (_, i) => result(store.get([id, i]))),
    )
    if (blobs.some((b) => !b)) throw Error('本地缓存缺失，请重新导入 STEP 文件。')
    model = await unpack(record, new Blob(blobs))
  }
  validate(model)
  return { model, history, restored: true }
}

function discard(tx, id, obsolete) {
  const models = tx.objectStore('models')
  const read = models.get(id)
  read.onsuccess = () => {
    if (read.result?.file) obsolete.push(read.result.file)
  }
  models.delete(id)
  tx.objectStore('chunks').delete(IDBKeyRange.bound([id, 0], [id, Infinity]))
}

async function persist(model, history, thumbnail, triangles, full) {
  const db = await dbReady
  validate(model)
  const { id, name } = model,
    obsolete = []
  const packed = full ? pack(model) : null
  const file = full ? await stage(packed.blob) : null
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(keys, 'readwrite')
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error || Error('缓存写入失败'))
      try {
        const cards = tx.objectStore('recents')
        function putCard(record) {
          const card = { id, name, quality: model.quality, time: Date.now(), thumbnail, triangles }
          card.bytes = cacheSize(record, history, card)
          cards.put(card, id)
        }
        if (full) {
          discard(tx, id, obsolete)
          const { record, blob } = packed
          if (file) record.file = file
          else {
            record.chunks = Math.ceil(blob.size / chunkSize)
            for (let i = 0; i < record.chunks; i++)
              tx.objectStore('chunks').put(blob.slice(i * chunkSize, (i + 1) * chunkSize), [id, i])
          }
          record.bytes = modelSize(record)
          tx.objectStore('models').put(record, id)
          putCard(record)
        } else {
          const exists = tx.objectStore('models').get(id)
          exists.onsuccess = () => {
            if (!exists.result || Object.keys(model.levels).some((q) => !exists.result.levels[q]))
              return tx.abort()
            putCard(exists.result)
          }
        }
        tx.objectStore('histories').put(history, id)
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } catch (e) {
    await removeFile(file)
    throw e
  }
  await Promise.all(obsolete.map(removeFile))
}

function enqueueWrite(operation) {
  const job = writes.then(operation)
  writes = job.catch(() => {})
  return job
}

export function save(model, history, thumbnail, triangles, full) {
  const snapshot = { ...model, levels: { ...model.levels } }
  return enqueueWrite(() => persist(snapshot, history, thumbnail, triangles, full))
}

export function deleteCachedModel(id) {
  return enqueueWrite(async () => {
    const db = await dbReady
    const obsolete = []
    await new Promise((resolve, reject) => {
      const tx = db.transaction(keys, 'readwrite')
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error || Error('缓存删除失败'))
      discard(tx, id, obsolete)
      tx.objectStore('histories').delete(id)
      tx.objectStore('recents').delete(id)
    })
    // Don't remove the backing file if the database transaction rolled back.
    return removeFile(obsolete[0])
  })
}
