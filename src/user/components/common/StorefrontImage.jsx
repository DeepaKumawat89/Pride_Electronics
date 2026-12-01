import { useEffect, useState } from 'react'

const DEFAULT_FALLBACK_IMAGE = '/favicon-192x192.png'
const loadedImageSources = new Set()

export default function StorefrontImage({
  src,
  srcSet,
  sizes,
  alt,
  fallbackSrc = DEFAULT_FALLBACK_IMAGE,
  onError,
  onLoad,
  className = '',
  ...imageProps
}) {
  const [displayedSrc, setDisplayedSrc] = useState(src || fallbackSrc)
  const [displayedSrcSet, setDisplayedSrcSet] = useState(srcSet || '')
  const [failedSrc, setFailedSrc] = useState('')
  const [loaded, setLoaded] = useState(() =>
    loadedImageSources.has(src || fallbackSrc),
  )

  useEffect(() => {
    const nextSource = src || fallbackSrc
    setDisplayedSrc(nextSource)
    setDisplayedSrcSet(srcSet || '')
    setFailedSrc('')
    setLoaded(loadedImageSources.has(nextSource))
  }, [fallbackSrc, src, srcSet])

  const handleLoad = (event) => {
    loadedImageSources.add(displayedSrc)
    setLoaded(true)
    onLoad?.(event)
  }

  const handleError = (event) => {
    const rejectedSrc = event.currentTarget.currentSrc || displayedSrc
    console.error('Storefront image failed to load.', {
      src: rejectedSrc,
      originalSrc: src,
      alt,
    })
    onError?.(event)

    if (displayedSrc !== fallbackSrc) {
      setFailedSrc(rejectedSrc)
      setDisplayedSrc(fallbackSrc)
      setDisplayedSrcSet('')
      setLoaded(loadedImageSources.has(fallbackSrc))
    }
  }

  return (
    <span
      className={`storefront-image-shell ${loaded ? 'is-loaded' : 'is-loading'} ${className}`}
      aria-hidden={alt === '' ? 'true' : undefined}
    >
      <img
        {...imageProps}
        src={displayedSrc}
        srcSet={displayedSrcSet || undefined}
        sizes={sizes}
        alt={alt}
        onLoad={handleLoad}
        onError={handleError}
        className="storefront-image-content"
        data-original-src={src || undefined}
        data-failed-src={failedSrc || undefined}
        data-image-fallback={failedSrc ? 'true' : undefined}
      />
    </span>
  )
}
