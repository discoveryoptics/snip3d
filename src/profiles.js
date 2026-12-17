// Mouse and trackpad preferences are independent of the lighting preset.
export const profiles = {
  blender: {
    name: 'Blender',
    mouse: '中键旋转 · Shift + 中键平移 · Ctrl + 中键缩放',
    trackpad: '双指旋转 · Shift + 双指平移 · 捏合缩放',
    keys: 'Home 显示全部，F 等轴测',
  },
  fusion: {
    name: 'Autodesk Fusion',
    mouse: '中键平移 · Shift + 中键旋转 · 滚轮缩放',
    trackpad: '双指平移 · Shift + 双指旋转 · 捏合缩放',
    keys: 'F6 或双击中键显示全部',
  },
  solidworks: {
    name: 'SOLIDWORKS',
    mouse: '中键旋转 · Ctrl + 中键平移 · Shift + 中键缩放',
    trackpad: '双指旋转 · Ctrl + 双指平移 · Shift + 双指或捏合缩放',
    keys: 'F 显示全部，Ctrl + 1 至 7 依次切换前、后、左、右、俯、仰、等轴测',
  },
  rhino: {
    name: 'Rhino',
    mouse: '右键正交平移、透视旋转 · Shift 平移 · Ctrl 缩放',
    trackpad: '双指正交平移、透视旋转 · Shift 平移 · 捏合缩放',
    keys: 'Ctrl + Shift + E 显示全部，Ctrl + Shift + 右键或双指可在正交视图中旋转',
  },
}
