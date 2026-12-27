import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { useI18n } from '../i18n'

interface LaunchDropdownProps {
  loaderLabel: string
  disabled?: boolean
  isAurora?: boolean
  onLaunch: (mode: 'quick' | 'gui') => void
}

export function LaunchDropdown({
  loaderLabel,
  disabled = false,
  isAurora = false,
  onLaunch
}: LaunchDropdownProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
    return undefined
  }, [open])

  const quickHint = isAurora
    ? t('library.launchQuickHintAurora')
    : t('library.launchQuickHintXxmi')
  const guiHint = isAurora
    ? t('library.launchGuiHintAurora')
    : t('library.launchGuiHintXxmi')

  return (
    <div ref={containerRef} className="launch-split-group">
      <button
        type="button"
        className="btn ghost launch-main-btn"
        disabled={disabled}
        onClick={() => {
          setOpen(false)
          onLaunch('quick')
        }}
        title={
          disabled
            ? t('library.launchLoaderHint')
            : t('library.launchQuickTooltip', { loader: loaderLabel, hint: quickHint })
        }
      >
        <Icon name="external" size={16} />
        <span>{t('library.launchQuickLoader', { loader: loaderLabel })}</span>
      </button>

      <button
        type="button"
        className={`btn ghost launch-caret-btn${open ? ' is-active' : ''}`}
        disabled={disabled}
        onClick={() => setOpen((curr) => !curr)}
        title={t('library.launchLoaderOptionsTooltip', { loader: loaderLabel })}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span className="import-caret">▾</span>
      </button>

      {open && !disabled ? (
        <div className="import-menu-popover launch-menu-popover" role="menu">
          <button
            type="button"
            className="import-menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onLaunch('quick')
            }}
          >
            <Icon name="external" size={14} />
            <span className="import-menu-item-text">
              <span>{t('library.launchQuickLoader', { loader: loaderLabel })}</span>
              <span className="import-menu-item-hint">{quickHint}</span>
            </span>
          </button>
          <button
            type="button"
            className="import-menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onLaunch('gui')
            }}
          >
            <Icon name="folder" size={14} />
            <span className="import-menu-item-text">
              <span>{t('library.launchGuiLoader', { loader: loaderLabel })}</span>
              <span className="import-menu-item-hint">{guiHint}</span>
            </span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
