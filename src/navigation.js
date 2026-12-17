import { MOUSE, Vector3 } from 'three'

// Camera position relative to the pivot, followed by screen-up (Z-up world).
export const views = [
  ['前视', [0, -1, 0], [0, 0, 1], '1'],
  ['后视', [0, 1, 0], [0, 0, 1], 'Ctrl+1'],
  ['左视', [-1, 0, 0], [0, 0, 1], 'Ctrl+3'],
  ['右视', [1, 0, 0], [0, 0, 1], '3'],
  ['俯视', [0, 0, 1], [0, 1, 0], '7'],
  ['仰视', [0, 0, -1], [0, -1, 0], 'Ctrl+7'],
  ['等轴测', [1, -1, 1], [0, 0, 1], 'F'],
]

export function align(camera, target, index, radius) {
  const [, direction, up] = views[index]
  camera.position.copy(target).addScaledVector(new Vector3(...direction).normalize(), radius)
  camera.up.fromArray(up)
  camera.lookAt(target)
  camera.updateMatrixWorld()
}

export function navigationKey(e) {
  const digits = /^(?:Numpad|Digit)(\d)$/.exec(e.code)?.[1]
  const reverse = e.ctrlKey || e.shiftKey
  if (e.metaKey || e.altKey) return
  if (['1', '3', '7'].includes(digits))
    return ['view', views.findIndex((v) => v[3] === (reverse ? 'Ctrl+' : '') + digits)]
  if (['2', '4', '6', '8'].includes(digits)) return [reverse ? 'pan' : 'orbit', Number(digits)]
  if (e.ctrlKey) return
  if (digits === '9') return ['opposite']
  if (digits === '5') return ['projection']
  if (e.code === 'Home') return ['frame']
  if (e.code === 'NumpadDecimal' || e.code === 'Period') return ['focus']
  if (e.code === 'NumpadAdd' || e.key === '+') return ['zoom', 1]
  if (e.code === 'NumpadSubtract' || e.key === '-') return ['zoom', -1]
  if (e.key.toLowerCase() === 'f') return ['view', 6]
}

// WheelEvent has no device identifier. Users can override the heuristic for
// high-resolution mice and touchpads that report only integral wheel ticks.
export function wheelAction(e, mode) {
  if (e.ctrlKey || e.metaKey) return 'zoom'
  if (e.shiftKey) return 'pan'
  if (mode === 'mouse') return 'zoom'
  if (mode === 'trackpad') return 'orbit'
  const y = Math.abs(e.deltaY)
  return e.deltaMode === 0 && (e.deltaX || y < 40 || (y % 100 && y % 120 && y % 40)) ? 'orbit' : 'zoom'
}

export function bindNavigation(controls, options) {
  const canvas = controls.domElement
  controls.mouseButtons.RIGHT = -1
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') return
      const action = e.ctrlKey || e.metaKey ? MOUSE.DOLLY : MOUSE.ROTATE
      controls.mouseButtons.MIDDLE = action
      controls.mouseButtons.LEFT = e.altKey || options().preview ? action : -1
      if (e.button === 1 || e.altKey) e.preventDefault()
    },
    true,
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      const action = wheelAction(e, options().inputMode)
      if (action === 'zoom') return
      e.preventDefault()
      e.stopImmediatePropagation()
      const unit = e.deltaMode === 0 ? 1 : 16
      if (action === 'pan') controls._pan(-e.deltaX * unit, -e.deltaY * unit)
      else {
        const scale = (unit * Math.PI) / canvas.clientHeight
        controls._rotateLeft(-e.deltaX * scale)
        controls._rotateUp(-e.deltaY * scale)
      }
      controls.update()
    },
    { passive: false, capture: true },
  )
  // Safari delivers trackpad pinches as cumulative GestureEvents.
  let pinch = 1
  canvas.addEventListener(
    'gesturestart',
    (e) => {
      e.preventDefault()
      pinch = 1
    },
    { passive: false },
  )
  canvas.addEventListener(
    'gesturechange',
    (e) => {
      e.preventDefault()
      if (e.scale > 0) {
        controls._dollyIn(pinch / e.scale)
        pinch = e.scale
        controls.update()
      }
    },
    { passive: false },
  )
}
