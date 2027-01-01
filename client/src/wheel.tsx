import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { bind, isReserved, keyName, keys, REACTIONS } from './reactions'

export type Action = { name: string; icon: ComponentChildren; key: string; run: (clicked: boolean) => void }

/** Actions in a circle, to click or to pick with their keys. `first` is the key that opens it, to learn them together. */
export function Wheel({ label, actions, first, close, children }: { label: string; actions: Action[]; first?: string; close: () => void; children?: ComponentChildren }) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { // at once, or a quick key goes to the office behind this
    host.current?.focus()
    const press = (e: KeyboardEvent) => {
      const action = actions.find((a) => a.key === e.code)
      if (e.code !== 'Escape' && !action) return
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
      action?.run(false)
    }
    window.addEventListener('keydown', press, { capture: true })
    return () => window.removeEventListener('keydown', press, { capture: true })
  }, [actions])
  const radius = Math.max(120, actions.length * 17)
  return (
    <div class="shade" onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={host} class="wheel" role="menu" aria-label={label} tabIndex={-1} style={{ '--radius': `${radius}px` }}>
        <div class="hub">{children ?? <b>{label}</b>}</div>
        {actions.map((action, i) => {
          const angle = (i / actions.length) * Math.PI * 2 - Math.PI / 2
          return (
            <button key={action.name} role="menuitem" onClick={() => { close(); action.run(true) }}
              style={{ transform: `translate(-50%, -50%) translate(${Math.cos(angle) * radius}px, ${Math.sin(angle) * radius}px)` }}>
              <span>{action.icon}</span>{action.name}{action.key && <i>{first && <><kbd>{first}</kbd> </>}<kbd>{keyName(action.key)}</kbd></i>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ReactionWheel({ pick, close }: { pick: (id: string, clicked: boolean) => void; close: () => void }) {
  const [changing, setChanging] = useState(false)
  const [waiting, setWaiting] = useState('')
  useLayoutEffect(() => {
    if (!waiting) return
    const press = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.code === 'Escape') return setWaiting('')
      if (isReserved(e.code)) return
      bind(waiting, e.code)
      setWaiting('')
    }
    window.addEventListener('keydown', press, { capture: true })
    return () => window.removeEventListener('keydown', press, { capture: true })
  }, [waiting])
  if (changing) {
    return (
      <div class="shade" onClick={(e) => { if (e.target === e.currentTarget) close() }}>
        <div class="popup keys" role="dialog" aria-label="Keys for reactions">
          <h2>Keys for reactions</h2>
          {REACTIONS.map((r) => (
            <button key={r.id} aria-pressed={waiting === r.id} onClick={() => setWaiting(r.id)}>
              <span>{r.emoji} {r.name}</span><kbd>{waiting === r.id ? 'press a key…' : keyName(keys.value[r.id]) || 'none'}</kbd>
            </button>
          ))}
          <button class="gold" onClick={() => setChanging(false)}>Done</button>
        </div>
      </div>
    )
  }
  return (
    <Wheel label="Reactions" first="R" close={close} actions={REACTIONS.map((r) => ({ name: r.name, icon: r.emoji, key: keys.value[r.id], run: (clicked) => pick(r.id, clicked) }))}>
      <p>Press <kbd>R</kbd>, then the key of a reaction.</p>
      <button onClick={() => setChanging(true)}>Change keys</button>
    </Wheel>
  )
}
