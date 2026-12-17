import { Vector3, Color, Group, Mesh, MeshStandardMaterial } from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { MeshoptEncoder } from 'meshoptimizer'
import { materials, opacityOf, parts, treeIndex } from './model.js'

export async function exportModel(format, model, nodes, objects, compress, hierarchy, job = {}) {
  const { hidden, byId } = treeIndex(nodes)
  const visible = parts(nodes).filter((n) => !hidden.has(n.id))
  if (!visible.length) throw Error('请先显示至少一个零件。')
  if (format === 'STEP') {
    const original = visible.length === model.meshes.length && visible.every((n) => !n.edits)
    if (original) return new Blob([model.source])
    const exact = visible.every((n) => !n.edits) && subsetStep(model, visible)
    if (exact) return new Blob([exact])
    return facetedStep(visible, objects, job)
  }
  const root = new Group(),
    groups = new Map()
  function getParent(id) {
    if (!id || !hierarchy) return root
    if (!groups.has(id)) {
      const g = new Group(),
        node = byId.get(id)
      g.name = node.name
      groups.set(id, g)
      getParent(node.parent).add(g)
    }
    return groups.get(id)
  }
  for (const n of visible) {
    const [metalness, roughness] = materials[n.material]
    const opacity = opacityOf(n)
    const o = new Mesh(
      objects.get(n.id).geometry,
      new MeshStandardMaterial({
        color: new Color(n.color),
        metalness,
        roughness,
        opacity,
        transparent: opacity < 1,
      }),
    )
    o.name = n.name
    getParent(n.parent).add(o)
  }
  root.updateMatrixWorld(true)
  if (format === 'STL') return new Blob([new STLExporter().parse(root, { binary: true })])
  root.scale.setScalar(0.001)
  root.rotation.x = -Math.PI / 2
  const raw = await new GLTFExporter().parseAsync(root, { binary: true })
  return new Blob([compress ? await compressGLB(raw) : raw], { type: 'model/gltf-binary' })
}

// Repack the exporter's tightly packed POSITION, NORMAL and index views.
export async function compressGLB(raw) {
  await MeshoptEncoder.ready
  const len = new DataView(raw).getUint32(12, true)
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 20, len)))
  const chunks = [],
    ext = 'EXT_meshopt_compression'
  let offset = 0
  for (const [i, view] of doc.bufferViews.entries()) {
    const a = doc.accessors.find((a) => a.bufferView === i)
    const stride = view.byteLength / a.count,
      mode = a.type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES'
    const input = new Uint8Array(raw, 28 + len + (view.byteOffset || 0), view.byteLength)
    const encoded = MeshoptEncoder.encodeGltfBuffer(input, a.count, stride, mode)
    view.buffer = 1
    view.extensions = {
      [ext]: {
        buffer: 0,
        byteOffset: offset,
        byteLength: encoded.length,
        byteStride: stride,
        count: a.count,
        mode,
      },
    }
    const padding = (4 - (encoded.length % 4)) % 4
    chunks.push(encoded, new Uint8Array(padding))
    offset += encoded.length + padding
  }
  doc.buffers[0].extensions = { [ext]: { fallback: true } }
  doc.buffers.unshift({ byteLength: offset })
  doc.extensionsUsed = [...(doc.extensionsUsed || []), ext]
  doc.extensionsRequired = [...(doc.extensionsRequired || []), ext]
  const json = new TextEncoder().encode(JSON.stringify(doc)),
    size = (json.length + 3) & ~3
  const header = new Uint32Array([0x46546c67, 2, 28 + size + offset, size, 0x4e4f534a])
  return new Blob([
    header,
    json,
    new Uint8Array(size - json.length).fill(32),
    new Uint32Array([offset, 0x004e4942]),
    ...chunks,
  ])
}

// For flat, unique-product OCCT assemblies, keep analytic surfaces and original placements.
// Reject ambiguous instance ordering instead of risking a different set of exported parts.
export function subsetStep(model, visible) {
  const text = new TextDecoder().decode(model.source)
  const records = [...text.matchAll(/#(\d+)\s*=\s*([^;]+);/g)]
  const links = records.filter((r) => r[2].startsWith('NEXT_ASSEMBLY_USAGE_OCCURRENCE('))
  if (!links.length || links.length !== model.meshes.length) return
  const refs = (r) => [...r[2].matchAll(/#(\d+)/g)].map((m) => m[1])
  const map = new Map(records.map((r) => [r[1], r]))
  const products = new Map(),
    keep = new Set(visible.map((n) => n.mesh))
  for (const [i, link] of links.entries()) {
    const [parent, id] = refs(link)
    if (!id || parent !== refs(links[0])[0] || products.has(id)) return
    const pd = map.get(id),
      formation = pd && map.get(refs(pd)[0]),
      product = formation && map.get(refs(formation)[0])
    if (!product || !product[2].startsWith('PRODUCT(')) return
    const name = product[2].match(/^PRODUCT\(\s*'[^']*',\s*'([^']+)'/)?.[1]
    if (!name || name !== model.meshes[i].name) return
    products.set(id, i)
  }
  if (new Set(model.meshes.map((m) => m.name)).size !== model.meshes.length) return
  const roots = records.filter((r) => {
    if (r[2].startsWith('APPLICATION_PROTOCOL_DEFINITION')) return true
    if (!/^(SHAPE_DEFINITION_REPRESENTATION|CONTEXT_DEPENDENT_SHAPE_REPRESENTATION)\(/.test(r[2]))
      return false
    const shape = map.get(refs(r)[r[2].startsWith('CONTEXT') ? 1 : 0])
    if (!shape) return false
    const target = refs(shape).at(-1)
    if (target === refs(links[0])[0]) return true
    const idx = products.get(target) ?? links.indexOf(map.get(target))
    return keep.has(idx)
  })
  if (roots.filter((r) => r[2].startsWith('SHAPE_DEFINITION_REPRESENTATION')).length !== keep.size + 1)
    return
  const ids = new Set(roots.map((r) => r[1]))
  for (const id of ids) {
    if (!map.has(id)) return
    refs(map.get(id)).forEach((ref) => ids.add(ref))
  }
  if (links.some((r, i) => ids.has(r[1]) !== keep.has(i))) return
  return (
    text.slice(0, records[0].index) +
    records
      .filter((r) => ids.has(r[1]))
      .map((r) => r[0])
      .join('\n') +
    '\nENDSEC;\nEND-ISO-10303-21;'
  )
}

export async function facetedStep(nodes, objects, { signal, progress } = {}) {
  const lines = [
    `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('Snip3D triangulated surface'),'2;1');
FILE_NAME('Snip3D.step','${new Date().toISOString().slice(0, 19)}',(''),(''),'Snip3D','Snip3D','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
#1=APPLICATION_CONTEXT('automotive design');
#2=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#1);
#3=PRODUCT_CONTEXT('',#1,'mechanical');
#4=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');
#5=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.));
#6=(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.));
#7=(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT());
#8=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),#5,'distance_accuracy_value','');
#9=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#8)) GLOBAL_UNIT_ASSIGNED_CONTEXT((#5,#6,#7)) REPRESENTATION_CONTEXT('','3D'));
`,
  ]
  // Flush chunks regularly, including within large parts. This keeps the final
  // STEP string from approaching the JS engine's maximum string length.
  const chunks = []
  const flush = () => {
    chunks.push(new Blob([lines.join('')]))
    lines.length = 0
  }
  const total = nodes.reduce((sum, n) => sum + objects.get(n.id).geometry.index.count, 0)
  let id = 9,
    done = 0
  function add(s) {
    const ref = '#' + ++id
    lines.push(ref + '=' + s + ';\n')
    return ref
  }
  for (const node of nodes) {
    const g = objects.get(node.id).geometry,
      p = g.attributes.position.array,
      t = g.index.array
    const name = node.name
      .replace(/[^ -~]/g, '_')
      .replaceAll("'", "''")
      .replaceAll('\\', '_')
    const product = add(`PRODUCT('${node.id}','${name}','',(#3))`)
    const form = add(`PRODUCT_DEFINITION_FORMATION('','',${product})`)
    const def = add(`PRODUCT_DEFINITION('design','',${form},#4)`)
    const shape = add(`PRODUCT_DEFINITION_SHAPE('','',${def})`)
    const points = [],
      faces = []
    const v0 = new Vector3(),
      u = new Vector3(),
      normal = new Vector3()
    const direction = (d) =>
      add(
        "DIRECTION('',(" +
          d
            .toArray()
            .map((x) => x.toExponential(10).toUpperCase())
            .join(',') +
          '))',
      )
    for (let i = 0; i < p.length; i += 3)
      points.push(
        add(
          "CARTESIAN_POINT('',(" +
            [p[i], p[i + 1], p[i + 2]].map((x) => x.toExponential(9).toUpperCase()).join(',') +
            '))',
        ),
      )
    for (let i = 0; i < t.length; i += 3) {
      if (lines.length > 12000) {
        flush()
        progress?.(40 + Math.round((58 * (done + i)) / total))
        if (globalThis.scheduler?.yield) await scheduler.yield()
        else await new Promise((resolve) => setTimeout(resolve, 0))
        signal?.throwIfAborted()
      }
      const loop = add(`POLY_LOOP('',(${points[t[i]]},${points[t[i + 1]]},${points[t[i + 2]]}))`)
      const bound = add(`FACE_OUTER_BOUND('',${loop},.T.)`)
      v0.fromArray(p, t[i] * 3)
      u.fromArray(p, t[i + 1] * 3)
        .sub(v0)
        .normalize()
      normal
        .fromArray(p, t[i + 2] * 3)
        .sub(v0)
        .cross(u)
        .negate()
        .normalize()
      const axis = add(`AXIS2_PLACEMENT_3D('',${points[t[i]]},${direction(normal)},${direction(u)})`)
      const plane = add(`PLANE('',${axis})`)
      faces.push(add(`FACE_SURFACE('',(${bound}),${plane},.T.)`))
    }
    done += t.length
    const shell = add(`OPEN_SHELL('',(${faces.join(',')}))`)
    const surface = add(`SHELL_BASED_SURFACE_MODEL('',(${shell}))`)
    const rep = add(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',(${surface}),#9)`)
    add(`SHAPE_DEFINITION_REPRESENTATION(${shape},${rep})`)
  }
  flush()
  return new Blob([...chunks, 'ENDSEC;\nEND-ISO-10303-21;'])
}
