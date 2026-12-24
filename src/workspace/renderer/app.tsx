import { createRoot } from 'react-dom/client'
import { start } from './blue/look'
import { Shell } from './shell/Shell'
import '@xterm/xterm/css/xterm.css'
import './font.css'

start()
createRoot(document.getElementById('root')!).render(<Shell />)
