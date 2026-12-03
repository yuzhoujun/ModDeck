import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface TooltipState {
  anchor: Element
  text: string
  visible: boolean
}

interface TooltipCoords {
  top: number
  left: number
  ready: boolean
}

export function GlobalTooltip() {
  const [tip, setTip] = useState<TooltipState | null>(null)
  const [coords, setCoords] = useState<TooltipCoords>({ top: -9999, left: -9999, ready: false })

  const tipRef = useRef<HTMLDivElement | null>(null)
  const activeAnchorRef = useRef<Element | null>(null)
  const stashedTitlesRef = useRef<Map<Element, string>>(new Map())
  const showTimerRef = useRef<number | null>(null)
  const lastHiddenAtRef = useRef<number>(0)
  const wasVisibleRef = useRef<boolean>(false)
  const attrObserverRef = useRef<MutationObserver | null>(null)
  const domObserverRef = useRef<MutationObserver | null>(null)

  useEffect(() => {
    const clearShowTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current)
        showTimerRef.current = null
      }
    }

    const disconnectObservers = () => {
      if (attrObserverRef.current) {
        attrObserverRef.current.disconnect()
        attrObserverRef.current = null
      }
      if (domObserverRef.current) {
        domObserverRef.current.disconnect()
        domObserverRef.current = null
      }
    }

    const restoreStashedTitles = () => {
      const map = stashedTitlesRef.current
      if (map.size === 0) return
      map.forEach((value, el) => {
        if (el.isConnected && !el.hasAttribute('title')) {
          el.setAttribute('title', value)
        }
      })
      map.clear()
    }

    const clearTooltip = () => {
      clearShowTimer()
      disconnectObservers()
      if (wasVisibleRef.current) {
        lastHiddenAtRef.current = Date.now()
      }
      wasVisibleRef.current = false
      activeAnchorRef.current = null
      restoreStashedTitles()
      setTip(null)
    }

    const stashAncestorsTitles = (anchor: Element) => {
      const map = stashedTitlesRef.current
      let cur: Element | null = anchor
      while (cur && cur !== document.documentElement) {
        const raw = cur.getAttribute('title')
        if (raw && raw.trim().length > 0 && !map.has(cur)) {
          map.set(cur, raw)
          cur.removeAttribute('title')
        }
        cur = cur.parentElement
      }
    }

    const findNearestTitledElement = (start: EventTarget | null): { el: Element; text: string } | null => {
      if (!(start instanceof Element)) return null
      let cur: Element | null = start
      while (cur && cur !== document.documentElement) {
        if (cur === activeAnchorRef.current) {
          const stashed = stashedTitlesRef.current.get(cur)
          if (stashed && stashed.trim().length > 0) {
            return { el: cur, text: stashed }
          }
        }
        const raw = cur.getAttribute('title')
        if (raw && raw.trim().length > 0) {
          return { el: cur, text: raw }
        }
        cur = cur.parentElement
      }
      return null
    }

    const activateTooltip = (anchor: Element, text: string, instantHint: boolean) => {
      if (activeAnchorRef.current === anchor) {
        return
      }
      clearTooltip()

      activeAnchorRef.current = anchor
      stashAncestorsTitles(anchor)

      const attrObs = new MutationObserver(() => {
        const curAnchor = activeAnchorRef.current
        if (!curAnchor || !curAnchor.isConnected) {
          clearTooltip()
          return
        }
        const nextRaw = curAnchor.getAttribute('title')
        if (nextRaw !== null) {
          if (nextRaw.trim().length > 0) {
            stashedTitlesRef.current.set(curAnchor, nextRaw)
            curAnchor.removeAttribute('title')
            setTip((prev) =>
              prev && prev.anchor === curAnchor ? { ...prev, text: nextRaw } : prev
            )
          } else {
            stashedTitlesRef.current.delete(curAnchor)
            clearTooltip()
          }
        }
      })
      attrObs.observe(anchor, { attributes: true, attributeFilter: ['title'] })
      attrObserverRef.current = attrObs

      const domObs = new MutationObserver(() => {
        const curAnchor = activeAnchorRef.current
        if (!curAnchor || !curAnchor.isConnected) {
          clearTooltip()
        }
      })
      if (document.body) {
        domObs.observe(document.body, { childList: true, subtree: true })
        domObserverRef.current = domObs
      }

      const recentlyVisible = Date.now() - lastHiddenAtRef.current < 250
      const delay = instantHint || recentlyVisible ? 80 : 280

      setTip({ anchor, text, visible: false })
      showTimerRef.current = window.setTimeout(() => {
        showTimerRef.current = null
        if (activeAnchorRef.current !== anchor || !anchor.isConnected) {
          clearTooltip()
          return
        }
        wasVisibleRef.current = true
        setTip((prev) =>
          prev && prev.anchor === anchor ? { ...prev, visible: true } : prev
        )
      }, delay)
    }

    const onPointerOver = (event: PointerEvent) => {
      const match = findNearestTitledElement(event.target)
      if (!match) {
        if (activeAnchorRef.current) clearTooltip()
        return
      }
      if (activeAnchorRef.current === match.el) return
      const isInstant = match.el.getAttribute('data-tooltip-instant') === 'true'
      activateTooltip(match.el, match.text, isInstant)
    }

    const onPointerOut = (event: PointerEvent) => {
      const curAnchor = activeAnchorRef.current
      if (!curAnchor) return
      const related = event.relatedTarget as Node | null
      if (related && curAnchor.contains(related)) return
      const match = findNearestTitledElement(related)
      if (match && match.el === curAnchor) return
      clearTooltip()
    }

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      let focusVisible = false
      try {
        focusVisible = target.matches(':focus-visible')
      } catch {
        focusVisible = false
      }
      if (!focusVisible) return
      const match = findNearestTitledElement(target)
      if (!match) return
      activateTooltip(match.el, match.text, true)
    }

    const onDismiss = () => {
      if (activeAnchorRef.current || stashedTitlesRef.current.size > 0) {
        clearTooltip()
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismiss()
      }
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        onDismiss()
      }
    }

    document.addEventListener('pointerover', onPointerOver, true)
    document.addEventListener('pointerout', onPointerOut, true)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('focusout', onDismiss, true)
    document.addEventListener('pointerdown', onDismiss, true)
    document.addEventListener('click', onDismiss, true)
    document.addEventListener('dragstart', onDismiss, true)
    document.addEventListener('wheel', onDismiss, true)
    document.addEventListener('scroll', onDismiss, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onDismiss)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      clearTooltip()
      document.removeEventListener('pointerover', onPointerOver, true)
      document.removeEventListener('pointerout', onPointerOut, true)
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('focusout', onDismiss, true)
      document.removeEventListener('pointerdown', onDismiss, true)
      document.removeEventListener('click', onDismiss, true)
      document.removeEventListener('dragstart', onDismiss, true)
      document.removeEventListener('wheel', onDismiss, true)
      document.removeEventListener('scroll', onDismiss, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onDismiss)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  useLayoutEffect(() => {
    if (!tip || !tip.visible || !tipRef.current || !tip.anchor.isConnected) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }
    const anchorRect = tip.anchor.getBoundingClientRect()
    const tipRect = tipRef.current.getBoundingClientRect()
    const margin = 8
    const gap = 8

    let top = anchorRect.top - tipRect.height - gap
    if (top < margin) {
      top = anchorRect.bottom + gap
    }
    const maxTop = Math.max(margin, window.innerHeight - tipRect.height - margin)
    top = Math.min(Math.max(margin, top), maxTop)

    let left = anchorRect.left + anchorRect.width / 2 - tipRect.width / 2
    const maxLeft = Math.max(margin, window.innerWidth - tipRect.width - margin)
    left = Math.min(Math.max(margin, left), maxLeft)

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      ready: true
    })
  }, [tip])

  if (!tip || !tip.visible || typeof document === 'undefined' || !document.body) {
    return null
  }

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className={`global-tooltip${coords.ready ? ' is-visible' : ''}`}
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`
      }}
    >
      {tip.text}
    </div>,
    document.body
  )
}
