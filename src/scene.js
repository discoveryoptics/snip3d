import { align, bindNavigation } from './navigation.js'
import { createSectionGuide, sectionPlanes } from './section.js'
import { batchKey, createBatches } from './batches'
import * as T from 'three'
import { FreeOrbitControls } from './free-orbit.js'
import { createLighting } from './lighting.js'
import { createViewAxes } from './view-axes.js'
import { geometry, materialValue, surfaceOf, parts, boundaries, faceAt, faceKey } from './model'

const V = T.Vector3
const sizeOf = (box) => box.getSize(new V()).length() || 1
const dispose = (o) => {
  o.geometry?.dispose()
  const material = o.userData.surface ?? o.material
  material?.dispose()
}

export function createScene(host, model, onPick, onStats, onView = () => {}) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  const canvas = renderer.domElement
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  host.append(canvas)
  const axes = model.source ? createViewAxes(host) : null
  const scene = new T.Scene()
  let guide
  let camera = new T.OrthographicCamera(),
    standard = 6
  const aligned = new T.Quaternion()
  camera.up.set(0, 0, 1)
  const controls = new FreeOrbitControls(camera, canvas)
  controls.zoomToCursor = true
  const lighting = createLighting(renderer, scene)
  const gridFills = new Map()
  function gridFill(color) {
    // Write the nearest surface's premultiplied RGBA once. Accumulating
    // alpha per part would turn a deep assembly opaque.
    if (!gridFills.has(color))
      gridFills.set(
        color,
        new T.MeshBasicMaterial({
          color: color || '#a5b3c6',
          opacity: color ? 0.5 : 0.14,
          blending: T.NoBlending,
          premultipliedAlpha: true,
          side: T.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
      )
    return gridFills.get(color)
  }
  function gridEdges(geometry, hidden) {
    // Cap opacity even where many internal edges overlap.
    return new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({
        wireframe: true,
        transparent: true,
        opacity: hidden ? 0.29 : 0.79,
        depthWrite: false,
        depthFunc: hidden ? T.GreaterDepth : T.LessEqualDepth,
        premultipliedAlpha: true,
        blending: T.CustomBlending,
        blendEquation: T.MaxEquation,
      }),
    )
  }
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
  bindNavigation(controls, () => ({
    inputMode: state?.inputMode,
    profile: state?.profile,
    preview: !model.source || state?.immersive,
  }))
  function render() {
    if (state.mode !== '网格') lighting.update(state.lighting, camera, bounds, controls.target)
    guide?.fit(camera)
    renderer.render(scene, camera)
    axes?.update(camera)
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
    if (standard !== null && 1 - Math.abs(camera.quaternion.dot(aligned)) > 1e-8) {
      standard = null
      onView(null, !!camera.isPerspectiveCamera)
    }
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
    const offset = state?.immersive ? 0 : 27
    const scale = (span / Math.min(w, h)) * 0.5
    Object.assign(camera, {
      left: -w * scale,
      right: w * scale,
      top: (h - 2 * offset) * scale,
      bottom: -(h + 2 * offset) * scale,
    })
    if (camera.isPerspectiveCamera) {
      camera.aspect = w / h
      camera.setViewOffset(w, h, 0, offset, w, h)
    }
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  function frameObjects(ids, index = null) {
    const box = new T.Box3()
    for (const [id, o] of objects)
      if (o.visible && (!ids || ids.has(id))) box.union(o.geometry.boundingBox)
    if (box.isEmpty()) {
      if (ids) return
      box.copy(bounds)
    }
    const center = box.getCenter(new V())
    // An axial view of a long part should fit its cross section, not its depth.
    const axis = index ?? standard
    const size = box.getSize(new V())
    if (camera.isOrthographicCamera && axis !== null && axis < 6) {
      size.setComponent([1, 1, 0, 0, 2, 2][axis], 0)
    }
    span = (size.length() || sizeOf(box)) * 1.09
    const radius = camera.isPerspectiveCamera ? span * 1.6 : Math.max(span, sizeOf(bounds)) * 4
    camera.zoom = 1
    camera.near = span * 0.0001
    camera.far = 50 * Math.max(span, sizeOf(bounds))
    if (index !== null) {
      align(camera, center, index, radius)
      standard = index
      aligned.copy(camera.quaternion)
    } else {
      camera.position.copy(center).addScaledVector(camera.getWorldDirection(new V()), -radius)
    }
    controls.target.copy(center)
    controls.update()
    resize()
    onView(standard, !!camera.isPerspectiveCamera)
  }
  function project(perspective) {
    if (!!camera.isPerspectiveCamera === perspective) return
    const prev = camera
    const distance = prev.position.distanceTo(controls.target)
    const height = perspective
      ? (prev.top - prev.bottom) / prev.zoom
      : prev.getViewSize(distance, new T.Vector2()).y
    const fov = 38
    camera = perspective ? new T.PerspectiveCamera(fov) : new T.OrthographicCamera()
    camera.quaternion.copy(prev.quaternion)
    camera.up.copy(prev.up)
    camera.near = prev.near
    camera.far = prev.far
    const radius = perspective
      ? height / (2 * Math.tan(T.MathUtils.degToRad(fov / 2)))
      : Math.max(span, sizeOf(bounds)) * 4
    camera.position.copy(controls.target).addScaledVector(prev.getWorldDirection(new V()), -radius)
    controls.object = camera
    resize()
    if (!perspective) camera.zoom = (camera.top - camera.bottom) / height
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    controls.update()
    onView(standard, perspective)
  }
  function fit(index = 6) {
    project(false)
    frameObjects(null, index)
  }
  function navigate(action, value) {
    if (action === 'view') return fit(value)
    if (action === 'frame') return frameObjects()
    if (action === 'focus') return frameObjects(state.selected)
    if (action === 'projection') return project(!camera.isPerspectiveCamera)
    if (action === 'opposite') {
      if (standard !== null && standard < 6) return fit(standard ^ 1)
      controls._rotateLeft(Math.PI)
    } else if (action === 'zoom') {
      if (value > 0) controls._dollyIn(0.8)
      else controls._dollyOut(0.8)
    } else {
      const x = value === 4 ? -1 : value === 6 ? 1 : 0
      const y = value === 2 ? -1 : value === 8 ? 1 : 0
      if (action === 'pan') controls._pan(-x * 40, y * 40)
      else {
        controls._rotateLeft((-x * Math.PI) / 12)
        controls._rotateUp((y * Math.PI) / 12)
      }
    }
    controls.update()
  }
  function paint() {
    const { selected, mode, candidates, faces, trim, hidden, clip } = state
    const handle = state.immersive ? null : state.clipHandle
    const cutting = clip?.some((value, i) => value !== (i < 3 ? 0 : 100))
    renderer.clippingPlanes = cutting || handle != null ? sectionPlanes(bounds, clip) : []
    if (handle != null && !guide) {
      guide = createSectionGuide()
      scene.add(guide.plane)
    }
    guide?.update(bounds, renderer.clippingPlanes, handle)
    for (const [id, o] of objects) {
      const { node } = o.userData
      const mark = !state.immersive && candidates?.has(id)
      o.visible = !hidden.has(id) || (trim === '去隐' && mark)
      const highlight = state.immersive
        ? null
        : mark
          ? trim === '去零'
            ? '#ffae36'
            : '#ff525e'
          : hover?.has(id)
            ? '#74dffc'
            : selected.has(id) && !faces.size
              ? '#41edb6'
              : null
      if (mode === '网格') {
        o.material = gridFill(highlight)
        batches?.paint(o, true)
      } else {
        const mat = o.userData.surface
        o.material = mat
        const preview = selected.has(id) ? state.surfacePreview : null
        const opacity = preview?.opacity ?? materialValue(node, 'opacity')
        mat.metalness = preview?.metalness ?? materialValue(node, 'metalness')
        mat.roughness = preview?.roughness ?? materialValue(node, 'roughness')
        // Tint selection without replacing the material being edited.
        mat.color.set(mark ? highlight : node.color)
        mat.emissive.set(highlight || 0)
        if (highlight && !mark) mat.color.lerp(mat.emissive, hover?.has(id) ? 0.32 : 0.18)
        mat.emissiveIntensity = mark ? 0.36 : 0.055
        mat.opacity = mark
          ? 0.46
          : !state.immersive && hover?.has(id)
            ? Math.min(0.78, opacity)
            : opacity
        mat.transparent = mat.opacity < 1
        mat.depthWrite = !mat.transparent
        batches?.paint(o, mat.transparent || !!highlight || selected.has(id) || mode !== '材质')
      }
      if (mode === '网格' && !o.userData.wire) {
        const wire = gridEdges(o.geometry, false)
        wire.add(gridEdges(o.geometry, true))
        o.userData.wire = wire
        o.add(wire)
      }
      const wire = o.userData.wire
      if (wire) {
        wire.visible = mode === '网格'
        if (wire.visible) {
          wire.material.color.set(highlight || 0xc4d3e2)
          const internal = wire.children[0].material
          internal.color.set(highlight || 0x93aac4)
          internal.opacity = highlight ? 0.62 : 0.29
        }
      }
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
      if (!state.immersive && faces.size) {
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
              ...(mode === '网格' && {
                opacity: 0.55,
                premultipliedAlpha: true,
                blending: T.NoBlending,
              }),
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
    if (first || state.mode !== next.mode)
      canvas.setAttribute('aria-label', (model.name || '导入预览') + ' · ' + next.mode + '视图')
    state = next
    const boxSelect = !state.immersive && state.tool === '框选'
    canvas.style.cursor = !model.source || state.immersive ? 'grab' : boxSelect ? 'crosshair' : 'default'
    controls.touches.ONE = boxSelect ? -1 : T.TOUCH.ROTATE
    const ids = new Set()
    for (const node of parts(state.nodes)) {
      ids.add(node.id)
      let obj = objects.get(node.id)
      const previous = obj?.userData.node
      if (!previous || (previous !== node && batchKey(previous) !== batchKey(node))) rebuild = true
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
          new T.MeshPhysicalMaterial({
            side: T.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        )
        obj.userData.surface = obj.material
        bounds.union(g.boundingBox)
        scene.add(obj)
        objects.set(node.id, obj)
      }
      if (obj.userData.node?.material !== node.material)
        obj.userData.surface.setValues(surfaceOf(node))
      obj.userData.node = node
      if (!model.source && state.drawCount != null) obj.geometry.setDrawRange(0, state.drawCount)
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
    else if (!model.source && rebuild) frameObjects()
  }
  const box = document.createElement('div')
  box.className = 'marquee'
  host.append(box)
  canvas.addEventListener('pointerdown', (e) => {
    if (!model.source || state.immersive || e.altKey || e.button !== 0 || !e.isPrimary) {
      drag = null
      return
    }
    drag = [e.offsetX, e.offsetY, e.pointerId]
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag[2] !== e.pointerId || (e.pointerType === 'touch' && state.tool !== '框选')) return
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
    if (!drag || drag[2] !== e.pointerId) return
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
    } else if (e.pointerType !== 'touch' || state.tool === '框选') {
      const v = new V()
      for (const o of list) {
        const g = o.geometry,
          found = new Set()
        for (let i = 0; i < g.index.count; i++) {
          v.fromBufferAttribute(g.attributes.position, g.index.array[i])
          if (renderer.clippingPlanes.some((p) => p.distanceToPoint(v) < 0)) continue
          v.project(camera)
          if (v.z < -1 || v.z > 1) continue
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
    const active = guide?.plane.visible
    if (active) guide.plane.visible = false
    render()
    const thumb = document.createElement('canvas')
    thumb.width = 300
    thumb.height = 180
    const ratio = Math.min(300 / canvas.width, 180 / canvas.height)
    const w = canvas.width * ratio,
      h = canvas.height * ratio
    thumb.getContext('2d').drawImage(canvas, (300 - w) / 2, (180 - h) / 2, w, h)
    if (active) {
      guide.plane.visible = true
      draw()
    }
    return thumb.toDataURL('image/webp', 0.78)
  }
  return {
    update,
    fit,
    navigate,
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
      for (const fill of gridFills.values()) fill.dispose()
      lighting.dispose()
      renderer.dispose()
      axes?.svg.remove()
      canvas.remove()
      box.remove()
    },
  }
}
