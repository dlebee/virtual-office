import type { LucideIcon } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect } from 'preact/hooks'
import { canPickSpeaker, devices, findDevices, type Kind, pick, picked } from './devices'
import { call, notice } from './office'

type IconButtonProps = { label: string; icon: LucideIcon; off?: boolean; small?: boolean; count?: number; onClick: () => void }

export function IconButton({ label, icon: Icon, off, small, count, onClick }: IconButtonProps) {
  return (
    <button type="button" class={`icon ${off ? 'off' : ''} ${small ? 'small' : ''}`} aria-label={count ? `${label}, ${count} new` : label} title={label} onClick={onClick}>
      <Icon size={small ? 15 : 20} />
      {!!count && <b class="count">{count}</b>}
    </button>
  )
}

export function Popup({ label, wide, side, close, children }: { label: string; wide?: boolean; side?: boolean; close: () => void; children: ComponentChildren }) {
  return <div class={`popup ${wide ? 'wide' : ''} ${side ? 'side' : ''}`} role="dialog" aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') close() }}>{children}</div>
}

const KIND_NAMES: Record<Kind, string> = { audioinput: 'Microphone', audiooutput: 'Sound', videoinput: 'Camera' }

/** Which microphone, speaker or camera to use. */
export function DeviceMenu({ kind, close }: { kind: Kind; close: () => void }) {
  const name = KIND_NAMES[kind]
  useEffect(() => {
    const find = () => void findDevices().catch(() => { notice.value = 'Allow the camera and microphone to choose them.' })
    find()
    navigator.mediaDevices.addEventListener('devicechange', find)
    return () => navigator.mediaDevices.removeEventListener('devicechange', find)
  }, [])
  const choices = devices.value.filter((d) => d.kind === kind)
  const current = choices.some((d) => d.deviceId === picked.value[kind]) ? picked.value[kind] : choices[0]?.deviceId
  const change = async (id: string) => {
    pick(kind, id)
    close()
    try { await call.room?.switchActiveDevice(kind, id) } catch (error) { notice.value = `${name}: ${error instanceof Error ? error.message : error}` }
  }
  return (
    <Popup label={name} close={close}>
      <h2>{name}</h2>
      {kind === 'audiooutput' && !canPickSpeaker ? <p>This browser always uses the sound output of your computer.</p>
        : choices.length === 0 ? <p>Looking…</p>
        : <div class="choices" role="radiogroup" aria-label={name}>
          {choices.map((d) => (
            <button key={d.deviceId} role="radio" aria-checked={d.deviceId === current} data-device={d.deviceId} onClick={() => void change(d.deviceId)}>{d.label || name}</button>
          ))}
        </div>}
    </Popup>
  )
}
