// Split only product assemblies with independently reachable solid geometry.
// All offsets are byte offsets. Even non-ASCII strings are copied verbatim.
const MiB = 1024 ** 2
export const limits = { scan: 30 * MiB, split: 80 * MiB, faces: 12000, batch: 34 * MiB, first: 10 * MiB }

function indexStep(bytes) {
  const text = new TextDecoder('latin1').decode(bytes)
  const header = /ENDSEC\s*;\s*DATA\s*;/i.exec(text)
  if (!header) return
  const head = header.index + header[0].length
  const size = Math.min(8000000, Math.max(4096, Math.ceil(bytes.length / 40)))
  const starts = new Uint32Array(size),
    ends = new Uint32Array(size)
  const definitions = [],
    contexts = [],
    solids = [],
    styles = [],
    presentations = []
  let faces = 0,
    max = 0,
    usages = 0
  const digit = (c) => c >= 48 && c <= 57
  function skip(i) {
    if (bytes[i] === 39) {
      const end = bytes.indexOf(39, i + 1)
      return end < 0 ? bytes.length : end
    }
    if (bytes[i] === 47 && bytes[i + 1] === 42) {
      const end = text.indexOf('*/', i + 2)
      return end < 0 ? bytes.length : end + 1
    }
    return i
  }
  for (let i = head; i < bytes.length; i++) {
    if (bytes[i] !== 35) {
      i = skip(i)
      continue
    }
    const start = i
    let id = 0
    while (digit(bytes[++i])) id = id * 10 + bytes[i] - 48
    if (!id || id >= size || starts[id]) return
    while (bytes[i] <= 32) i++
    if (bytes[i++] !== 61) return
    while (bytes[i] <= 32) i++
    starts[id] = start
    max = Math.max(max, id)
    if (text.startsWith('SHAPE_DEFINITION_REPRESENTATION', i)) definitions.push(id)
    else if (text.startsWith('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION', i)) contexts.push(id)
    else if (text.startsWith('NEXT_ASSEMBLY_USAGE_OCCURRENCE', i)) usages++
    else if (text.startsWith('MANIFOLD_SOLID_BREP', i) || text.startsWith('BREP_WITH_VOIDS', i))
      solids.push(id)
    else if (text.startsWith('ADVANCED_FACE', i)) faces++
    else if (text.startsWith('STYLED_ITEM', i)) styles.push([id, -1])
    else if (text.startsWith('OVER_RIDING_STYLED_ITEM', i)) styles.push([id, -2])
    else if (text.startsWith('MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION', i))
      presentations.push(id)
    for (; i < bytes.length && bytes[i] !== 59; i++) i = skip(i)
    if (i === bytes.length) return
    ends[id] = i + 1
  }
  function visit(id, add) {
    for (let i = starts[id] + 1, end = ends[id]; i < end; i++) {
      if (bytes[i] !== 35) {
        i = skip(i)
        continue
      }
      let n = 0
      while (digit(bytes[i + 1])) n = n * 10 + bytes[++i] - 48
      add(n)
    }
  }
  const refs = (id) => {
    const a = []
    visit(id, (n) => a.push(n))
    return a
  }
  const record = (id) => (starts[id] ? text.slice(starts[id], ends[id]) : '')
  return {
    starts,
    ends,
    max,
    head,
    visit,
    refs,
    record,
    definitions,
    contexts,
    solids,
    styles,
    presentations,
    faces,
    usages,
  }
}

export function planStep(bytes, options = {}) {
  const config = { ...limits, ...options }
  if (bytes.length < config.scan) return
  const index = indexStep(bytes)
  if (
    !index ||
    !index.contexts.length ||
    index.contexts.length !== index.usages ||
    (bytes.length < config.split && index.faces < config.faces)
  )
    return
  const { starts, ends, max, head, visit, refs, record } = index
  const aspects = [],
    products = new Map(),
    children = new Map(),
    links = []
  for (const id of index.definitions) {
    const shape = refs(id)[0]
    if (/=\s*PROPERTY_DEFINITION\s*\(/.test(record(shape))) {
      const aspect = refs(shape).at(-1)
      if (/=\s*SHAPE_ASPECT\s*\(/.test(record(aspect))) aspects.push([id, refs(aspect).at(-1)])
    }
    if (!/=\s*PRODUCT_DEFINITION_SHAPE\s*\(/.test(record(shape))) continue
    const product = refs(shape).at(-1)
    if (!/=\s*PRODUCT_DEFINITION\s*\(/.test(record(product))) continue
    if (products.has(product)) return
    products.set(product, id)
  }
  for (const id of index.contexts) {
    const usage = refs(refs(id)[1]).at(-1)
    const [parent, child] = refs(usage)
    if (!products.has(parent) || !products.has(child)) return
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(child)
    links.push({ id, parent, child })
  }
  const leaves = [...products.keys()].filter((id) => !children.has(id)).sort((a, b) => a - b)
  if (leaves.length < 2) return
  // Count repeated occurrences without expanding the entire assembly tree.
  const instances = new Map(),
    parents = new Map()
  for (const { child } of links) parents.set(child, (parents.get(child) || 0) + 1)
  const ready = [...products.keys()].filter((id) => !parents.has(id))
  for (const id of ready) instances.set(id, 1)
  for (const id of ready) {
    for (const child of children.get(id) || []) {
      const count = (instances.get(child) || 0) + instances.get(id)
      if (!Number.isSafeInteger(count)) return
      instances.set(child, count)
      parents.set(child, parents.get(child) - 1)
      if (!parents.get(child)) ready.push(child)
    }
  }
  if (ready.length !== products.size) return

  const seen = new Uint32Array(max + 1),
    work = []
  const solidIds = new Set(index.solids),
    solids = []
  let stamp = 0,
    weight = 0,
    missing = false
  function add(id) {
    if (!starts[id]) {
      missing = true
      return
    }
    if (seen[id] === stamp) return
    seen[id] = stamp
    weight += ends[id] - starts[id] + 1
    if (solidIds.has(id)) solids.push(id)
    work.push(id)
  }
  function expand() {
    while (work.length) visit(work.pop(), add)
  }
  const included = (id) => seen[id] === stamp
  const owned = new Set(),
    parts = new Map(),
    sizes = new Map()
  for (const id of leaves) {
    stamp++
    weight = 0
    solids.length = 0
    add(products.get(id))
    expand()
    if (!solids.length || missing) return
    for (const solid of solids) owned.add(solid)
    sizes.set(id, weight)
    parts.set(id, solids.length * instances.get(id))
  }
  if (owned.size !== index.solids.length) return
  const batches = []
  let batch = [],
    budget = 0
  for (const id of leaves) {
    if (batch.length && budget + sizes.get(id) > (batches.length ? config.batch : config.first)) {
      batches.push(batch)
      budget = 0
      batch = []
    }
    batch.push(id)
    budget += sizes.get(id)
  }
  batches.push(batch)
  const styles = index.styles
    .map(([id, at]) => [id, refs(id).at(at)])
    .filter(([, target]) =>
      /=\s*(ADVANCED_FACE|MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|CLOSED_SHELL)\s*\(/.test(record(target)),
    )
  const presentations = index.presentations.map((id) => [id, refs(id)])
  const encoder = new TextEncoder()
  function slice(ids) {
    const keep = new Set(ids)
    let before
    do {
      before = keep.size
      for (const { parent, child } of links) if (keep.has(child)) keep.add(parent)
    } while (before !== keep.size)
    stamp++
    weight = 0
    solids.length = 0
    for (const id of keep) add(products.get(id))
    for (const link of links) if (keep.has(link.child)) add(link.id)
    expand()
    // Some exporters attach the names and styles of multi-solid products via shape aspects.
    for (const [id, shape] of aspects) if (included(shape)) add(id)
    expand()
    // Presentation lists are reverse references and often span the entire file.
    for (const [id, target] of styles) if (included(target)) add(id)
    expand()
    let tail = ''
    for (const [id, list] of presentations) {
      const selected = list.slice(0, -1).filter(included)
      if (!selected.length || included(id)) continue
      add(list.at(-1))
      tail +=
        '#' +
        id +
        "=MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(#" +
        selected.join(',\n#') +
        '),#' +
        list.at(-1) +
        ');\n'
    }
    expand()
    if (missing) throw Error('STEP 装配引用不完整')
    const footer = encoder.encode(tail + 'ENDSEC;\nEND-ISO-10303-21;\n')
    const out = new Uint8Array(head + 1 + weight + footer.length)
    out.set(bytes.subarray(0, head))
    let offset = head
    out[offset++] = 10
    for (let id = 1; id <= max; id++)
      if (included(id)) {
        const a = starts[id],
          b = ends[id]
        for (let j = a; j < b; j++) out[offset++] = bytes[j]
        out[offset++] = 10
      }
    out.set(footer, offset)
    return out
  }
  return {
    batches,
    slice,
    size: (ids) => ids.reduce((n, id) => n + sizes.get(id), 0),
    expected: (ids) => ids.reduce((n, id) => n + parts.get(id), 0),
  }
}

// parseBatch owns the bytes until the kernel has finished. Only completed chunks
// move to the UI. Sorting by split path makes re-meshing independent of timing.
export async function runStep(bytes, parseBatch, notify, options = {}) {
  // Scale the preview batches down for small assemblies. Keep the large
  // model limits and deterministic leaf order for subsequent face edits.
  const small = options.progressive && bytes.length < limits.split
  let plan = planStep(
    bytes,
    small
      ? {
          ...options,
          scan: 0,
          split: 0,
          first: Math.min(limits.first, bytes.length / 8),
          batch: bytes.length / 4,
        }
      : options,
  )
  if (small && plan?.batches.length === 1) plan = null
  if (!plan) {
    try {
      await parseBatch(bytes, '0')
      return
    } catch (error) {
      plan = planStep(bytes, { ...options, scan: 0, split: 0 })
      if (!plan) throw error
    }
  }
  const { batches, expected, slice } = plan
  const queue = batches.map((ids, i) => ({ ids, key: String(i).padStart(8, '0') }))
  queue.sort((a, b) => plan.size(b.ids) - plan.size(a.ids))
  queue.unshift(queue.pop())
  const stats = {
    total: expected(batches.flat()),
    batches: queue.length,
    done: 0,
    parts: 0,
    triangles: 0,
    retries: 0,
  }
  notify({ ...stats })
  async function processBatch({ ids, key }) {
    let count
    try {
      count = await parseBatch(slice(ids), key, expected(ids))
    } catch (error) {
      if (ids.length === 1) throw error
      stats.batches++
      stats.retries++
      notify({ ...stats })
      const mid = Math.ceil(ids.length / 2)
      await processBatch({ ids: ids.slice(0, mid), key: key + '0' })
      await processBatch({ ids: ids.slice(mid), key: key + '1' })
      return
    }
    stats.done++
    stats.triangles += count
    stats.parts += expected(ids)
    notify({ ...stats })
  }
  async function consume() {
    while (queue.length) await processBatch(queue.shift())
  }
  const jobs = Array.from({ length: Math.min(queue.length, options.parallel || 2) }, consume)
  try {
    await Promise.all(jobs)
  } catch (error) {
    if (!small) throw error
    // A valid small file may use relationships our partitioner can't preserve.
    // Drain concurrent jobs before replacing all partial results with one import.
    queue.length = 0
    await Promise.allSettled(jobs)
    await parseBatch(bytes, '0')
  }
}

export function mergeStep(chunks) {
  const root = { name: '', meshes: [], children: [] },
    meshes = []
  for (const [, data] of [...chunks].sort(([a], [b]) => a.localeCompare(b))) {
    const offset = meshes.length
    function merge(target, source) {
      for (const id of source.meshes) target.meshes.push(offset + id)
      // Match occurrences only across batches. Siblings may have identical names.
      const previous = target.children.slice()
      for (const child of source.children) {
        const i = previous.findIndex((n) => n.name === child.name)
        let node = i < 0 ? null : previous.splice(i, 1)[0]
        if (!node) {
          node = { name: child.name, meshes: [], children: [] }
          target.children.push(node)
        }
        merge(node, child)
      }
    }
    merge(root, data.root)
    for (const m of data.meshes) meshes.push(m)
  }
  return { root, meshes }
}
