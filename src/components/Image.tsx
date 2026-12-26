import React, { useState } from 'react'
import NextImage from 'next/image'

export interface ImageProps {
  src: string
  width?: number
  height?: number
  lqip?: string
  alt?: string
  avif?: string
  webp?: string
}

const Image: React.FC<ImageProps> = props => {
  const { src, alt = '', width = 1280, height = 720, lqip, avif, webp } = props
  const [failed, setFailed] = useState(false)
  const original = (
    <NextImage
      className="mdx-img max-w-full mx-auto"
      width={width}
      height={height}
      src={src}
      alt={alt}
      placeholder={lqip ? 'blur' : 'empty'}
      blurDataURL={lqip}
    />
  )

  // Keep the existing responsive next/image element as the native and error fallback.
  if (!avif || !webp || failed) return original
  return (
    <picture className="contents" onError={() => setFailed(true)}>
      <source type="image/avif" srcSet={avif} />
      <source type="image/webp" srcSet={webp} />
      {original}
    </picture>
  )
}

export default Image
