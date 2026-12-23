/// <reference types="vite/client" />

declare global {
    interface ImportMetaEnv {
        readonly VITE_API_URL?: string
        readonly VITE_GITHUB_CLIENT_ID: string
        // 'all' or 'admin': who sees the /use_api page. Default: all in dev, admin in production builds.
        readonly VITE_API_PAGE_ACCESS?: 'all' | 'admin'
    }

    interface ImportMeta {
        readonly env: ImportMetaEnv
    }
}
