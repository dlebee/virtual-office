import { Settings as Gear, Trash2 } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { IconButton, Popup } from './controls'
import { desktop } from './desktop'
import { address, company } from './server'

/** About this office on this computer. Removing it needs the desktop app, which has the list. */
export function OfficeSettings({ close }: { close: () => void }) {
  const [sure, setSure] = useState(false)
  const name = company.value || 'this office'
  return (
    <Popup label="Office settings" close={close}>
      <h2>Office settings</h2>
      <div><b>{company.value || 'New office'}</b>{address.value && <><br /><small>{address.value}</small></>}</div>
      {desktop.remove && (sure ? <>
        <p role="alert">Remove {name}? You leave it, and this computer forgets how to sign in. The office itself stays.</p>
        <button autofocus onClick={() => setSure(false)}>Keep it</button>
        <button class="danger" onClick={() => desktop.remove!()}>Remove</button>
      </> : <button class="danger" onClick={() => setSure(true)}><Trash2 size={16} /> Remove this office…</button>)}
      {!sure && <button onClick={close}>Close</button>}
    </Popup>
  )
}

/** At the door, as an office that nobody can get into has to be removable too. */
export function DoorSettings() {
  const [open, setOpen] = useState(false)
  return <div class="door-settings">
    <IconButton label="Office settings" icon={Gear} onClick={() => setOpen(!open)} />
    {open && <OfficeSettings close={() => setOpen(false)} />}
  </div>
}
