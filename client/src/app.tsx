import { Door } from './door'
import { session } from './office'
import { OfficeView } from './office-view'

export const App = () => (session.value ? <OfficeView session={session.value} /> : <Door />)
