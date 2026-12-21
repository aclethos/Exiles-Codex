import { useEffect, useRef } from 'react'

/** Size the floating window to its content. */
export function useFit<T extends HTMLElement>(deps: unknown[]) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => window.poe.ui.fit(Math.ceil(el.getBoundingClientRect().height) + 2)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return ref
}
