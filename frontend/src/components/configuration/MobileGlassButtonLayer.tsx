import { useEffect, useState } from 'react'

import { GlassLayer } from '@/components/liquid-glass/glass-layer'
import { SOLID_GLASS_QUERY, useMobileNavStyle } from '@/lib/mobile-nav-style'

export function MobileGlassButtonLayer() {
  const transparency = useMobileNavStyle((state) => state.glassTransparency)
  const [simplify, setSimplify] = useState(true)

  useEffect(() => {
    const media = window.matchMedia(`(prefers-reduced-motion: reduce), ${SOLID_GLASS_QUERY}`)
    const sync = () => setSimplify(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  if (simplify || transparency === 0) return null
  return <GlassLayer surface="liquid" except=".mobile-panel-nav" />
}
