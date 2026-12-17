// A monochrome light mask, projected through the assembly from the moon.
// Draw the near twigs and distant crown separately for different penumbras.
let cached
export function canopyMask() {
  if (cached) return cached
  const size = 1024
  function layer() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    return canvas.getContext('2d')
  }
  const light = layer(),
    shade = layer()
  light.fillStyle = 'white'
  light.fillRect(0, 0, size, size)
  shade.lineCap = 'round'
  let seed = 2465
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function leaf(x, y, angle, length) {
    shade.save()
    shade.translate(x, y)
    shade.rotate(angle)
    shade.scale(length, length * (0.6 + 0.5 * random()))
    shade.beginPath()
    shade.moveTo(0, 0)
    shade.bezierCurveTo(0.24, -0.36, 0.57, -0.24, 1, 0.05)
    shade.bezierCurveTo(0.72, 0.08, 0.36, 0.42, 0, 0)
    shade.fill()
    shade.restore()
  }
  function branch(x, y, angle, length, width, depth) {
    const steps = depth ? 6 : 4
    for (let i = 0; i < steps; i++) {
      angle += (random() - 0.5) * 0.43
      const dx = (Math.cos(angle) * length) / steps,
        dy = (Math.sin(angle) * length) / steps
      shade.lineWidth = width * (1 - (0.68 * i) / steps)
      shade.beginPath()
      shade.moveTo(x, y)
      x += dx
      y += dy
      shade.lineTo(x, y)
      shade.stroke()
      const side = i % 2 ? 1 : -1
      const spread = side * (0.4 + 0.75 * random())
      if (depth && i > 0) {
        branch(x, y, angle + spread, length * (0.25 + 0.28 * random()), width * 0.35, depth - 1)
      } else if (!depth) {
        leaf(x, y, angle + spread, 22 + random() * 39)
        if (i === steps - 1) leaf(x, y, angle - spread, 28 + random() * 26)
      }
    }
  }
  function project(blur, opacity) {
    light.filter = 'blur(' + blur + 'px)'
    light.globalAlpha = opacity
    light.drawImage(shade.canvas, 0, 0)
    shade.clearRect(0, 0, size, size)
  }
  branch(50, -15, 1.05, 920, 33, 3)
  branch(1020, 940, -2.32, 860, 31, 3)
  project(9, 0.64)
  branch(-45, 725, -0.36, 860, 26, 3)
  branch(995, 20, 2.1, 590, 18, 3)
  branch(615, 1080, -1.33, 440, 17, 2)
  project(2.6, 0.98)
  cached = light.canvas
  return cached
}
