// Browser databases don't expose per-record disk usage. Count binary payloads
// once, then estimate structured data by its UTF-8 size, sharing undo nodes.
function dataSize(data) {
  let binary = 0
  const seen = new WeakSet()
  const json = JSON.stringify(data, (_, value) => {
    if (!value || typeof value !== 'object') return value
    if (seen.has(value)) return null
    seen.add(value)
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      binary += value.byteLength
      return null
    }
    return value
  })
  return binary + new TextEncoder().encode(json).byteLength
}

export function modelSize(record) {
  if (record.bytes != null) return record.bytes
  // Legacy inline models contain typed arrays. Packed models use [offset, length]
  // descriptors into a blob shared by the STEP source and all mesh levels.
  let bytes = dataSize(record)
  if (record.sourceSize != null) {
    bytes += record.sourceSize
    for (const list of [record.meshes, ...Object.values(record.levels)])
      for (const { p, n, t } of list) bytes += (p[1] + n[1] + t[1]) * 4
  }
  return bytes
}

export function cacheSize(record, history, card) {
  return modelSize(record) + dataSize(history) + dataSize(card)
}

export function formatSize(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = bytes ? Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10)) : 0
  return (bytes / 1024 ** i).toFixed(i > 1 ? 2 : i) + ' ' + units[i]
}
