import * as T from 'three'

export const qualityNames = ['粗略', '标准', '精细', '极致']
// Older cache records were always tessellated at standard quality.
export const importQuality = (model) => model.quality ?? 1

export const materials = {
  拉丝金属: { metalness: 0.76, roughness: 0.25, specularIntensity: 1, ior: 1.5, opacity: 1 },
  磨砂塑料: { metalness: 0, roughness: 0.4, specularIntensity: 0.95, ior: 1.58, opacity: 1 },
  半透明玻璃: { metalness: 0, roughness: 0.065, specularIntensity: 1, ior: 1.7, opacity: 0.36 },
  橡胶: { metalness: 0, roughness: 0.96, specularIntensity: 0.1, ior: 1.5, opacity: 1 },
}
export const materialValue = (node, key) => node[key] ?? materials[node.material][key]
export function surfaceOf(node) {
  return {
    ...materials[node.material],
    metalness: materialValue(node, 'metalness'),
    roughness: materialValue(node, 'roughness'),
    opacity: materialValue(node, 'opacity'),
  }
}
export const parts = (nodes) => nodes.filter((n) => n.mesh != null)
export const fmt = (n) => n.toLocaleString('en-US')
export const faceKey = (id, f) => id + ':' + f

export function structure(data, labels, name) {
  const nodes = []
  function group(name, parent = null) {
    const id = 'g' + nodes.length
    nodes.push({ id, name, parent })
    return id
  }
  function add(i, parent, label) {
    const m = data.meshes[i]
    const color = m.color || m.faces.find((f) => f.color)?.color
    nodes.push({
      id: 'p' + i,
      mesh: i,
      parent,
      name: labels?.[i].name || label || m.name || '零件 ' + (i + 1),
      color:
        labels?.[i].color ||
        (color ? '#' + new T.Color().setRGB(...color, T.SRGBColorSpace).getHexString() : '#bcc9d5'),
      material: '拉丝金属',
    })
  }
  const root = group(name.replace(/\.ste?p$/i, ''))
  if (labels) {
    const groups = {}
    labels.forEach((m, i) => add(i, (groups[m.group] ??= group(m.group, root))))
  } else {
    function walk(node, parent, top) {
      const count = node.children.length + node.meshes.length
      if (!top && count > 1) parent = group(node.name || '装配体', parent)
      node.meshes.forEach((i) => add(i, parent, count === 1 ? node.name : ''))
      node.children.forEach((n) => walk(n, parent, top && count === 1))
    }
    walk(data.root, root, true)
  }
  return nodes
}

export function treeIndex(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n])),
    children = new Map(),
    hidden = new Set()
  for (const n of nodes) {
    if (!children.has(n.parent)) children.set(n.parent, [])
    children.get(n.parent).push(n)
  }
  function collect(ids) {
    const set = new Set(ids)
    for (const id of set) for (const n of children.get(id) || []) set.add(n.id)
    return set
  }
  for (const id of collect(nodes.filter((n) => n.hidden).map((n) => n.id))) hidden.add(id)
  return { byId, children, hidden, collect }
}

export function commit(history, title, nodes) {
  const steps = history.steps.slice(0, history.at + 1)
  steps.push({ title, nodes })
  return { steps, at: steps.length - 1 }
}

// Reuse the source buffers for untouched parts. Repack modified faces to remove orphan vertices.
export function geometry(model, node) {
  const src = model.meshes[node.mesh]
  const g = new T.BufferGeometry()
  let { p, n, t, faces } = src
  if (node.edits) {
    const base = importQuality(model)
    const pos = [],
      norm = [],
      idx = [],
      ranges = []
    src.faces.forEach((_, i) => {
      const q = node.edits[i] ?? base
      if (q === -1) return
      const m = q === base ? src : model.levels[q][node.mesh]
      const face = m.faces[i],
        first = idx.length / 3,
        remap = new Map()
      for (let j = 3 * face.first; j < 3 * (face.last + 1); j++) {
        const v = m.t[j]
        if (!remap.has(v)) {
          remap.set(v, pos.length / 3)
          pos.push(m.p[3 * v], m.p[3 * v + 1], m.p[3 * v + 2])
          if (m.n.length) norm.push(m.n[3 * v], m.n[3 * v + 1], m.n[3 * v + 2])
        }
        idx.push(remap.get(v))
      }
      ranges.push({ first, last: idx.length / 3 - 1, id: i })
    })
    p = new Float32Array(pos)
    n = new Float32Array(norm)
    t = new Uint32Array(idx)
    faces = ranges
  }
  g.setAttribute('position', new T.BufferAttribute(p, 3))
  g.setIndex(new T.BufferAttribute(t, 1))
  if (n.length && n.length === p.length) g.setAttribute('normal', new T.BufferAttribute(n, 3))
  else g.computeVertexNormals()
  g.userData.faces = faces
  g.computeBoundingBox()
  return g
}

export function faceAt(g, tri) {
  const faces = g.userData.faces
  let lo = 0,
    hi = faces.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (faces[mid].last < tri) lo = mid + 1
    else hi = mid
  }
  return faces[lo]?.id ?? lo
}

export function boundaries(g) {
  const idx = g.index.array,
    out = []
  for (const { first, last } of g.userData.faces) {
    const edges = new Map()
    for (let i = 3 * first; i < 3 * (last + 1); i += 3)
      for (let j = 0; j < 3; j++) {
        const a = idx[i + j],
          b = idx[i + ((j + 1) % 3)],
          k = Math.min(a, b) * g.attributes.position.count + Math.max(a, b)
        if (edges.has(k)) edges.delete(k)
        else edges.set(k, [a, b])
      }
    for (const [a, b] of edges.values()) out.push(a, b)
  }
  const lines = new T.BufferGeometry()
  lines.setAttribute('position', g.attributes.position)
  lines.setIndex(out)
  return lines
}
