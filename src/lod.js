import { MeshoptSimplifier as simplify } from 'meshoptimizer'
self.onmessage = async ({ data }) => {
  await simplify.ready
  const transfers = []
  const reduced = data.map(({ p, n, t }) => {
    const [indices] = simplify.simplify(t, p, 3, 3 * Math.floor(t.length / 12), 0.005)
    if (!indices.length || indices.length >= t.length * 0.9) return null
    const [remap, count] = simplify.compactMesh(indices)
    const positions = new Float32Array(count * 3),
      normals = new Float32Array(count * 3)
    for (let i = 0; i < remap.length; i++) {
      const j = remap[i]
      if (j >= count) continue
      for (let a = 0; a < 3; a++) {
        positions[j * 3 + a] = p[i * 3 + a]
        normals[j * 3 + a] = n[i * 3 + a]
      }
    }
    transfers.push(positions.buffer, normals.buffer, indices.buffer)
    return { p: positions, n: normals, t: indices }
  })
  postMessage(reduced, transfers)
}
