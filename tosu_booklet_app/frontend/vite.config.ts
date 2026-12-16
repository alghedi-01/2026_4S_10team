import { defineConfig } from 'vite';

/**
 * 開発サーバー（http://localhost:5173）利用時に、
 * /api, /view, /admin/view へのリクエストを Flask（http://127.0.0.1:5000）へプロキシする設定。
 * これにより開発時でも同一オリジンでセッションCookieとサーバー権限チェックが正常に機能します。
 */
export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
      '/view': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
      '/admin/view': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
    },
  },
});