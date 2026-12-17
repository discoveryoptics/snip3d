// Files without independent products can only be tessellated as a whole.
// Reveal completed meshes, or actual triangle ranges for a single solid.
export function* previewSteps(meshes) {
  const single = meshes.length === 1
  const total = meshes.length
  const units = single ? meshes[0].t.length / 3 : total
  const batches = Math.min(6, units)
  for (let done = 1; done <= batches; done++) {
    const end = Math.ceil((units * done) / batches)
    const preview = single ? meshes : meshes.slice(0, end)
    const triangles = single ? end : preview.reduce((sum, m) => sum + m.t.length / 3, 0)
    yield {
      preview,
      drawCount: single ? 3 * end : Infinity,
      stats: {
        total,
        parts: single ? Number(done === batches) : end,
        done,
        batches,
        triangles,
        retries: 0,
        display: true,
      },
    }
  }
}

export function previewQueue(progress, signal) {
  let pending = Promise.resolve(),
    next = 0
  const interval = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 115
  function schedule(details) {
    pending = pending.then(async () => {
      if (signal.aborted) return
      // Coalesce bursts from fast workers into separate visible frames.
      const wait = next - performance.now()
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
      if (signal.aborted) return
      const { stats } = details
      const ratio = stats.display ? stats.done / stats.batches : stats.parts / stats.total
      progress(ratio * 100, details)
      next = performance.now() + (stats.batches <= 8 ? interval : 0)
    })
  }
  return {
    schedule,
    async finish() {
      await pending
      if (!signal.aborted && interval) await new Promise((resolve) => setTimeout(resolve, interval))
      signal.throwIfAborted()
    },
  }
}
