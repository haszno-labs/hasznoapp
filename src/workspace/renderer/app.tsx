import { createRoot } from 'react-dom/client'
import { Shell } from './shell/Shell'
import '@xterm/xterm/css/xterm.css'

createRoot(document.getElementById('root')!).render(<Shell />)
