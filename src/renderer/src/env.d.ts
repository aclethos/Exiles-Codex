/// <reference types="vite/client" />
import type { PoeApi } from '../../shared/types'

declare global {
  interface Window {
    poe: PoeApi
  }
}

export {}
