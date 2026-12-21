/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_VK_APP_ID?: string
  readonly VITE_VK_REDIRECT_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
