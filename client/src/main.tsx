import { render } from 'preact'
import { App } from './app'
import './notify'
import './style.css'

render(<App />, document.getElementById('app')!)
