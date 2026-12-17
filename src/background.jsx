import React, { useEffect, useRef, useState } from 'react'
import { Check, Image as ImageIcon, ImagePlus, X } from 'lucide-react'
import { formatSize } from './usage.js'

const choices = { black: '纯黑', void: '虚空', custom: '自定义图片' }

export function useImageUrl(file) {
  const [url, setUrl] = useState()
  useEffect(() => {
    if (!file) return setUrl(undefined)
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}

export function BackgroundPicker({ background, url, changeBackground }) {
  const dialog = useRef(),
    input = useRef()
  const [error, setError] = useState('')
  const { kind, file } = background
  function choose(next, image = file) {
    if (next === 'custom' && !image) return input.current.click()
    changeBackground({ kind: next, file: image })
    dialog.current.close()
  }
  async function upload(e) {
    const next = e.target.files[0]
    e.target.value = ''
    if (!next) return
    const image = new Image()
    image.src = URL.createObjectURL(next)
    try {
      await image.decode()
      if (dialog.current?.open) choose('custom', next)
    } catch {
      setError('无法读取这张图片，请选择有效的图片文件。')
    } finally {
      URL.revokeObjectURL(image.src)
    }
  }
  return (
    <>
      <button
        className="background-tool"
        aria-label="背景"
        aria-haspopup="dialog"
        title={'背景 · ' + choices[kind]}
        onClick={() => {
          setError('')
          dialog.current.showModal()
        }}
      >
        <ImageIcon size={16} />
        <span>背景</span>
      </button>
      <dialog
        ref={dialog}
        className="background-picker"
        aria-labelledby="background-title"
        closedby="any"
      >
        <form method="dialog" className="row">
          <h1 id="background-title">视口背景</h1>
          <button aria-label="关闭背景设置">
            <X size={17} />
          </button>
        </form>
        <div className="background-options">
          {Object.entries(choices).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={id === kind}
              autoFocus={id === kind}
              onClick={() => choose(id)}
            >
              <span
                aria-hidden="true"
                className={'swatch bg-' + id}
                style={id === 'custom' && url ? { backgroundImage: 'url(' + url + ')' } : undefined}
              >
                {id === 'custom' && !url && <ImagePlus size={23} />}
                {id === kind && <Check size={17} className="current-bg" />}
              </span>
              {label}
            </button>
          ))}
        </div>
        <input
          hidden
          aria-label="选择背景图片"
          ref={input}
          type="file"
          accept="image/*"
          onChange={upload}
        />
        {file && (
          <div className="row image-file">
            <span className="ellipsis" title={file.name}>
              {file.name}
            </span>
            <small>{formatSize(file.size)}</small>
            <button onClick={() => input.current.click()}>更换</button>
            <button onClick={() => choose(kind === 'custom' ? 'black' : kind, null)}>移除</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <p>背景在本浏览器中共用，仅影响视口显示。</p>
      </dialog>
    </>
  )
}
