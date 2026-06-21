/// <reference types="vite/client" />

import type { MinecraftControlApi } from '../main/preload';

declare global {
  interface Window {
    minecraftControl: MinecraftControlApi;
  }
}
