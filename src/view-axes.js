import { Quaternion } from 'three'
import { axisColors } from './section.js'

export function createViewAxes(host) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'view-axes')
  svg.setAttribute('viewBox', '-56 -56 112 112')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', '世界坐标系 · X 红色，Y 绿色，Z 蓝色')
  const axes = axisColors.map((color, i) => {
    const axis = 'XYZ'[i]
    const arm = document.createElementNS(svg.namespaceURI, 'g')
    arm.setAttribute('stroke', color)
    arm.innerHTML = `<path fill="none" stroke-width="2.5"/>
      <path fill="none" stroke-width="1.6" stroke-dasharray="3 3" opacity=".75"/>
      <circle r="4" fill="#181d24" stroke-width="1.7"/>`
    const label = document.createElementNS(svg.namespaceURI, 'g')
    label.innerHTML = `<circle r="10" stroke="${color}" stroke-width="1.5"/>
      <text text-anchor="middle" dy=".35em">${axis}</text>`
    svg.append(arm)
    const [line, tail, tip] = arm.children
    return { line, tail, tip, label, color, x: 0, y: 0 }
  })
  svg.insertAdjacentHTML('beforeend', '<circle r="3.5" fill="#e1e8f1" stroke="#14181e"/>')
  for (const { label } of axes) svg.append(label)
  host.append(svg)
  const last = new Quaternion(0, 0, 0, 0)
  function update(camera) {
    if (last.equals(camera.quaternion)) return
    last.copy(camera.quaternion)
    // The first three columns transform world axes into view directions.
    // SVG's Y axis points down. Ignore translation and projection entirely.
    const m = camera.matrixWorldInverse.elements
    for (const [i, a] of axes.entries()) {
      const x = m[4 * i],
        y = -m[4 * i + 1],
        z = m[4 * i + 2]
      a.x = 42 * x
      a.y = 42 * y
      a.line.setAttribute('d', `M0 0L${a.x} ${a.y}`)
      a.tail.setAttribute('d', `M0 0L${-30 * x} ${-30 * y}`)
      a.tip.setAttribute('transform', `translate(${-30 * x} ${-30 * y})`)
      // An outlined axial label indicates that positive points into the screen.
      const away = z < -0.96
      a.label.firstElementChild.setAttribute('fill', away ? '#14181e' : a.color)
      a.label.lastElementChild.setAttribute('fill', away ? a.color : '#11161c')
    }
    // When two axes project to the same ray, separate their labels only.
    for (let i = 0; i < axes.length; i++)
      for (let j = 0; j < i; j++) {
        const a = axes[i],
          b = axes[j]
        const dx = a.x - b.x,
          dy = a.y - b.y
        const distance = Math.hypot(dx, dy)
        if (distance >= 22) continue
        const offset = (22 - distance) / 2
        const ux = distance < 1e-6 ? 1 : dx / distance,
          uy = distance < 1e-6 ? 0 : dy / distance
        a.x += ux * offset
        a.y += uy * offset
        b.x -= ux * offset
        b.y -= uy * offset
      }
    for (const { label, x, y } of axes) label.setAttribute('transform', `translate(${x} ${y})`)
  }
  return { svg, update }
}
