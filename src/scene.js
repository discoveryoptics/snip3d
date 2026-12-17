import { createBatches } from './batches'
import * as T from 'three'
import { FreeOrbitControls } from './free-orbit.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { geometry, materials, parts, boundaries, faceAt, faceKey } from './model'

const V = T.Vector3
const orientation = new V(2.3, -2.1, 3)
const sizeOf = (box) => box.getSize(new V()).length() || 1
const dispose = (o) => {
  o.geometry?.dispose()
  o.material?.dispose()
}

export function createScene(host, model, onPick, onStats) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  const canvas = renderer.domElement
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  host.append(canvas)
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera()
  camera.up.set(0, 0, 1)
  const controls = new FreeOrbitControls(camera, canvas)
  controls.zoomToCursor = true
  const room = new RoomEnvironment(),
    gen = new T.PMREMGenerator(renderer)
  const env = gen.fromScene(room, 0.04)
  scene.environment = env.texture
  room.dispose()
  gen.dispose()
  scene.add(new T.HemisphereLight(0xffffff, 0x9199ae, 1.25))
  const key = new T.DirectionalLight(0xffffff, 1.7)
  key.position.set(3, -4, 6)
  scene.add(key)
  const objects = new Map(),
    bounds = new T.Box3()
  let state,
    batches,
    stopMotion,
    span = 1,
    hover,
    drag,
    frame,
    stats = ''
  function render() {
    renderer.render(scene, camera)
    const { calls, triangles } = renderer.info.render
    const id = calls + '-' + triangles
    if (stats !== id) {
      stats = id
      onStats({
        calls,
        triangles: [...objects.values()].reduce(
          (s, o) => s + (o.visible ? o.geometry.index.count / 3 : 0),
          0,
        ),
      })
    }
  }
  function draw() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(render)
  }
  controls.addEventListener('change', () => {
    if (batches && state.mode === '材质') {
      batches.motion(true)
      clearTimeout(stopMotion)
      stopMotion = setTimeout(() => {
        batches?.motion(false)
        draw()
      }, 140)
    }
    draw()
  })
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h)
    const scale = (span / Math.min(w, h)) * 0.5
    Object.assign(camera, {
      left: -w * scale,
      right: w * scale,
      top: (h - 54) * scale,
      bottom: -(h + 54) * scale,
    })
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  function fit(direction = orientation) {
    const box = new T.Box3()
    for (const o of objects.values()) if (o.visible) box.union(o.geometry.boundingBox)
    if (box.isEmpty()) box.copy(bounds)
    span = sizeOf(box) * 1.09
    const center = box.getCenter(new V())
    camera.zoom = 1
    camera.near = 0.001 * span
    camera.far = 50 * span
    camera.position.copy(center).addScaledVector(direction.clone().normalize(), span * 4)
    camera.up.set(0, 0, 1)
    camera.lookAt(center)
    controls.target.copy(center)
    controls.update()
    resize()
  }
  function paint() {
    const { selected, mode, candidates, faces, trim, hidden, clip } = state
    const planes = []
    if (clip)
      for (const [i, percent] of clip.entries()) {
        const axis = 'xyz'[i % 3],
          sign = i < 3 ? 1 : -1
        const normal = new V()
        normal[axis] = sign
        planes.push(
          new T.Plane(
            normal,
            -sign * T.MathUtils.lerp(bounds.min[axis], bounds.max[axis], percent / 100),
          ),
        )
      }
    renderer.clippingPlanes = planes
    for (const [id, o] of objects) {
      const { node } = o.userData
      const mat = o.material,
        [metalness, roughness, opacity] = materials[node.material]
      const mark = candidates?.has(id)
      o.visible = !hidden.has(id) || (trim === '去隐' && mark)
      const highlight = mark
        ? trim === '去零'
          ? '#ffae36'
          : '#ff525e'
        : hover?.has(id)
          ? '#74dffc'
          : selected.has(id) && !faces.size
            ? '#41edb6'
            : null
      mat.color.set(highlight || node.color)
      mat.emissive.set(highlight || 0)
      mat.emissiveIntensity = mark ? 0.36 : 0.13
      mat.metalness = highlight ? 0.3 : metalness
      mat.roughness = roughness
      mat.opacity = mark ? 0.46 : hover?.has(id) ? 0.78 : opacity
      mat.transparent = mat.opacity < 1
      mat.depthWrite = !mat.transparent
      batches?.paint(o, !!highlight || selected.has(id) || mode !== '材质')
      if (mode === '网格' && !o.userData.wire) {
        const wire = new T.Mesh(
          o.geometry,
          new T.MeshBasicMaterial({
            wireframe: true,
            color: 0x14212e,
            transparent: true,
            opacity: 0.65,
          }),
        )
        o.userData.wire = wire
        o.add(wire)
      }
      if (o.userData.wire) o.userData.wire.visible = mode === '网格'
      if (mode === '线框' && !o.userData.lines) {
        const lines = new T.LineSegments(
          boundaries(o.geometry),
          new T.LineBasicMaterial({ color: 0x0e1720 }),
        )
        o.userData.lines = lines
        o.add(lines)
      }
      if (o.userData.lines) o.userData.lines.visible = mode === '线框'
      if (o.userData.patch) {
        o.remove(o.userData.patch)
        dispose(o.userData.patch)
        o.userData.patch = null
      }
      if (faces.size) {
        const indices = []
        o.geometry.userData.faces.forEach(({ first, last, id: f }, i) => {
          if (faces.has(faceKey(id, f ?? i)))
            for (let j = 3 * first; j < 3 * (last + 1); j++) indices.push(o.geometry.index.array[j])
        })
        if (indices.length) {
          const g = new T.BufferGeometry()
          g.setAttribute('position', o.geometry.attributes.position)
          g.setIndex(indices)
          const patch = new T.Mesh(
            g,
            new T.MeshBasicMaterial({
              color: 0xffaa42,
              side: T.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
            }),
          )
          o.userData.patch = patch
          o.add(patch)
        }
      }
    }
    draw()
  }
  function update(next) {
    const first = !state
    let rebuild = first
    state = next
    controls.enabled = state.tool !== '框选'
    canvas.style.cursor = controls.enabled ? 'grab' : 'crosshair'
    const ids = new Set()
    for (const node of parts(state.nodes)) {
      ids.add(node.id)
      let obj = objects.get(node.id)
      if (obj?.userData.node.material !== node.material) rebuild = true
      if (obj && obj.userData.node.edits !== node.edits) {
        rebuild = true
        obj.traverse(dispose)
        scene.remove(obj)
        obj = null
      }
      if (!obj) {
        const g = geometry(model, node)
        obj = new T.Mesh(
          g,
          new T.MeshStandardMaterial({
            side: T.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        )
        bounds.union(g.boundingBox)
        scene.add(obj)
        objects.set(node.id, obj)
      }
      obj.userData.node = node
    }
    for (const [id, obj] of objects)
      if (!ids.has(id)) {
        rebuild = true
        obj.traverse(dispose)
        objects.delete(id)
        scene.remove(obj)
      }
    if (rebuild && model.source) {
      batches?.dispose()
      batches = createBatches(scene, objects, draw)
    }
    paint()
    if (first) fit()
  }
  const box = document.createElement('div')
  box.className = 'marquee'
  host.append(box)
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    drag = [e.offsetX, e.offsetY]
    if (state.tool === '框选') canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || state.tool !== '框选') return
    Object.assign(box.style, {
      display: 'block',
      left: Math.min(drag[0], e.offsetX) + 'px',
      top: Math.min(drag[1], e.offsetY) + 'px',
      width: Math.abs(e.offsetX - drag[0]) + 'px',
      height: Math.abs(e.offsetY - drag[1]) + 'px',
    })
  })
  canvas.addEventListener('pointercancel', () => {
    drag = null
    box.style.display = 'none'
  })
  canvas.addEventListener('pointerup', (e) => {
    if (!drag) return
    box.style.display = 'none'
    const [x, y] = drag
    drag = null
    const list = [...objects.values()].filter((o) => o.visible)
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const hits = new Map()
    if (Math.hypot(x - e.offsetX, y - e.offsetY) < 5) {
      const ray = new T.Raycaster()
      ray.layers.enableAll()
      ray.setFromCamera({ x: (e.offsetX / w) * 2 - 1, y: 1 - (e.offsetY / h) * 2 }, camera)
      const hit = ray
        .intersectObjects(list, false)
        .find((hit) => renderer.clippingPlanes.every((p) => p.distanceToPoint(hit.point) >= 0))
      if (hit) hits.set(hit.object.userData.node.id, [faceAt(hit.object.geometry, hit.faceIndex)])
    } else if (state.tool === '框选') {
      const v = new V()
      for (const o of list) {
        const g = o.geometry,
          found = new Set()
        for (let i = 0; i < g.index.count; i++) {
          v.fromBufferAttribute(g.attributes.position, g.index.array[i])
          if (renderer.clippingPlanes.some((p) => p.distanceToPoint(v) < 0)) continue
          v.project(camera)
          const u = ((v.x + 1) * w) / 2,
            t = ((1 - v.y) * h) / 2
          if ((u - x) * (u - e.offsetX) <= 0 && (t - y) * (t - e.offsetY) <= 0) {
            found.add(faceAt(g, Math.floor(i / 3)))
            if (state.trim !== '修面') break
          }
        }
        if (found.size) hits.set(o.userData.node.id, [...found])
      }
    } else return
    onPick(hits, e.shiftKey || e.ctrlKey || e.metaKey)
  })

  // Offscreen object IDs give a grid of parallel visibility rays per orientation.
  function exterior(perFace = false) {
    const view = new T.Scene(),
      names = [null],
      visible = new Set()
    const target = new T.WebGLRenderTarget(384, 384)
    const pixel = new Uint8Array(384 * 384 * 4)
    const radius = sizeOf(bounds) * 0.51,
      center = bounds.getCenter(new V())
    const eye = new T.OrthographicCamera(-radius, radius, radius, -radius, 0.001 * radius, 5 * radius)
    const prev = renderer.clippingPlanes
    renderer.clippingPlanes = []
    try {
      for (const [id, o] of objects) {
        if (!o.visible) continue
        const g = o.geometry,
          c = new T.Color()
        const mat = new T.MeshBasicMaterial({ side: T.DoubleSide })
        let geo = g
        if (perFace) {
          geo = g.toNonIndexed()
          const array = new Float32Array(geo.attributes.position.count * 3)
          g.userData.faces.forEach(({ first, last, id: f }, i) => {
            c.setHex(names.push(faceKey(id, f ?? i)) - 1, T.LinearSRGBColorSpace)
            for (let k = first * 9; k < (last + 1) * 9; k += 3) c.toArray(array, k)
          })
          geo.setAttribute('color', new T.BufferAttribute(array, 3))
          mat.vertexColors = true
        } else mat.color.setHex(names.push(id) - 1, T.LinearSRGBColorSpace)
        view.add(new T.Mesh(geo, mat))
      }
      renderer.setRenderTarget(target)
      for (const x of [-1, 0, 1])
        for (const y of [-1, 0, 1])
          for (const z of [-1, 0, 1]) {
            if (!x && !y && !z) continue
            eye.position.copy(center).addScaledVector(new V(x, y, z).normalize(), radius * 2)
            eye.lookAt(center)
            renderer.render(view, eye)
            renderer.readRenderTargetPixels(target, 0, 0, 384, 384, pixel)
            for (let i = 0; i < pixel.length; i += 4) {
              const item = names[pixel[i] * 65536 + pixel[i + 1] * 256 + pixel[i + 2]]
              if (item) visible.add(item)
            }
          }
      return visible
    } finally {
      renderer.setRenderTarget(null)
      renderer.clippingPlanes = prev
      target.dispose()
      view.children.forEach((o) => {
        o.material.dispose()
        if (perFace) o.geometry.dispose()
      })
      draw()
    }
  }
  function snapshot() {
    batches?.motion(false)
    render()
    const thumb = document.createElement('canvas')
    thumb.width = 300
    thumb.height = 180
    const ratio = Math.min(300 / canvas.width, 180 / canvas.height)
    const w = canvas.width * ratio,
      h = canvas.height * ratio
    thumb.getContext('2d').drawImage(canvas, (300 - w) / 2, (180 - h) / 2, w, h)
    return thumb.toDataURL('image/webp', 0.78)
  }
  return {
    update,
    fit,
    exterior,
    snapshot,
    objects,
    hover(ids) {
      hover = ids
      paint()
    },
    destroy() {
      cancelAnimationFrame(frame)
      clearTimeout(stopMotion)
      batches?.dispose()
      observer.disconnect()
      controls.dispose()
      scene.traverse(dispose)
      env.dispose()
      renderer.dispose()
      canvas.remove()
      box.remove()
    },
  }
}
