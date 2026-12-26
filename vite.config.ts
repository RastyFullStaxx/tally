import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // A new deploy downloads in the background and waits until Update is tapped (src/app/updates.ts),
      // so nothing reloads mid-entry.
      registerType: "prompt",
      pwaAssets: { config: true, overrideManifestIcons: true },
      manifest: {
        name: "Tally",
        short_name: "Tally",
        description: "A money notebook that works offline and stays on your phone.",
        theme_color: "#0B1426",
        background_color: "#0B1426",
        display: "standalone",
        lang: "en-PH",
        categories: ["finance", "productivity"],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,webp,ico,woff2}"],
        // Inter only stands in for SF Pro off Apple devices: keep the subsets holding Latin text and the ₱ sign.
        // The news is a request, not a page of the app.
        navigateFallbackDenylist: [/^\/api\//],
        globIgnores: ["**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*"],
      },
    }),
  ],
  // Safari 16 doesn't preload modules. There the service worker has them, so it needs no stand-in for it.
  build: { modulePreload: { polyfill: false } },
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
})
