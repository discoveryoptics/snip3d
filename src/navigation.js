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

export function viewKey(index, profile) {
  return profile === 'solidworks' ? 'Ctrl+' + (index + 1) : views[index][3]
}

export function navigationKey(e, profile = 'blender') {
  const digits = /^(?:Numpad|Digit)(\d)$/.exec(e.code)?.[1]
  const mod = e.ctrlKey || e.metaKey
  if (!e.altKey) {
    if (profile === 'solidworks') {
      if (mod && !e.shiftKey && digits >= 1 && digits <= 7) return ['view', Number(digits) - 1]
      if (!mod && e.code === 'KeyF') return ['frame']
    }
    if (profile === 'fusion' && !mod && e.code === 'F6') return ['frame']
    if (profile === 'rhino' && mod && e.shiftKey && e.code === 'KeyE') return ['frame']
  }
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
export function wheelAction(
  e,
  mode,
  profile = 'blender',
  perspective = false,
  controlDown = false,
) {
  // Chromium emits Ctrl+wheel for a pinch without a physical Control keydown.
  if (e.ctrlKey && !controlDown) return 'zoom'
  const y = Math.abs(e.deltaY)
  const swipe =
    mode === 'trackpad' ||
    (mode !== 'mouse' &&
      e.deltaMode === 0 &&
      (e.deltaX || y < 40 || (y % 100 && y % 120 && y % 40)))
  if (!swipe) return profile === 'blender' && e.shiftKey ? 'pan' : 'zoom'
  return dragAction(e, profile, perspective)
}

export function dragAction(e, profile, perspective) {
  const mod = e.ctrlKey || e.metaKey
  if (profile === 'solidworks') return mod ? 'pan' : e.shiftKey ? 'zoom' : 'orbit'
  if (profile === 'rhino' && mod && e.shiftKey) return 'orbit'
  if (mod) return 'zoom'
  if (profile === 'fusion') return e.shiftKey ? 'orbit' : 'pan'
  if (profile === 'rhino' && !perspective) return 'pan'
  return e.shiftKey ? 'pan' : 'orbit'
}

function mouseBinding(action, e) {
  if (action === 'zoom') return MOUSE.DOLLY
  // OrbitControls swaps PAN and ROTATE whenever a modifier is held.
  const swapped = Boolean(e.ctrlKey || e.metaKey || e.shiftKey)
  return (action === 'pan') !== swapped ? MOUSE.PAN : MOUSE.ROTATE
}

export function bindNavigation(controls, options) {
  const canvas = controls.domElement
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') return
      const { profile, preview } = options()
      const action = mouseBinding(dragAction(e, profile, controls.object.isPerspectiveCamera), e)
      controls.mouseButtons.MIDDLE = action
      controls.mouseButtons.RIGHT = profile === 'rhino' ? action : -1
      controls.mouseButtons.LEFT = e.altKey
        ? action
        : preview
          ? mouseBinding(dragAction(e, 'blender'), e)
          : -1
      if (e.button === 1 || e.altKey) e.preventDefault()
    },
    true,
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      const { inputMode, profile } = options()
      const action = wheelAction(
        e,
        inputMode,
        profile,
        controls.object.isPerspectiveCamera,
        controls._controlActive,
      )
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
