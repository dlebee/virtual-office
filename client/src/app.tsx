import { desktop } from './desktop'
import { Door } from './door'
import { session } from './office'
import { OfficeView } from './office-view'
import { DoorSettings } from './settings'

export const App = () => (session.value ? <OfficeView session={session.value} /> : <><Door />{desktop.remove && <DoorSettings />}</>)
