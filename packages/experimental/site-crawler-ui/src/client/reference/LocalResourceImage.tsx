import { useEffect, useRef, useState } from 'react'
import { useStore } from './store.tsx'

/** Show the bytes stored for a resource and load visible thumbnails on demand. */
export function LocalResourceImage({ id, alt, className }: { id?: string | undefined; alt: string; className?: string }) {
  const { readResourceImage } = useStore()
  const element = useRef<HTMLSpanElement>(null)
  const [image, setImage] = useState<{ id: string; src?: string; error?: string }>()
  useEffect(() => {
    if (!id || !element.current) return
    let active = true
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      void readResourceImage(id).then((result) => {
        if (!active) return
        setImage(result.ok ? { id, src: result.value } : { id, error: result.error.message })
      }).catch(() => {
        if (active) setImage({ id, error: '无法读取本地图片' })
      })
    })
    observer.observe(element.current)
    return () => { active = false; observer.disconnect() }
  }, [id])
  const shown = image?.id === id ? image : undefined
  return <span ref={element} className={`crawler-local-image ${className ?? ''}`}>
    {shown?.src ? <img src={shown.src} alt={alt} className={className} /> :
      <span className={className} title={shown?.error}>{id && !shown?.error ? '读取中' : '-'}</span>}
  </span>
}
