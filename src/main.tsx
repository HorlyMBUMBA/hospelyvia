import {NetworkStatus} from './NetworkStatus'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import './suggestions.css'
import './mobile-lists.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NetworkStatus />
    <App />
  </StrictMode>,
)
