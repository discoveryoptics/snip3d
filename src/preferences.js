import { useState } from 'react'

// Browser-local UI preferences are independent of model data and undo history.
export function usePreference(name, options) {
  const key = 'snip3d.' + name
  const [value, set] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      if (options.includes(saved)) return saved
    } catch {
      /* Local file mode may disable storage. */
    }
    return options[0]
  })
  return [
    value,
    (next) => {
      set(next)
      try {
        localStorage.setItem(key, next)
      } catch {
        /* Keep the in-memory choice. */
      }
    },
  ]
}
