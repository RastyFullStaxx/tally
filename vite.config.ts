import { resolve } from "node:path"
import { crc32, deflateSync } from "node:zlib"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { VitePWA } from "vite-plugin-pwa"

const NAVY = "#0B1426"

/** Every iPhone screen since iOS 16.4: width, height and density. One that isn't here opens white, as all of them would without a picture. */
const SCREENS = [[375, 667, 2], [375, 812, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3], [414, 736, 3], [414, 896, 2], [414, 896, 3], [420, 912, 3], [428, 926, 3], [430, 932, 3], [440, 956, 3]] // prettier-ignore

/** A picture of one colour: a PNG of one bit a pixel, about 600 bytes at any size. */
function plain(width: number, height: number, hex: string) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 0, 0, 0])
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  const rows = deflateSync(Buffer.alloc((1 + Math.ceil(width / 8)) * height), { level: 9 })
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("PLTE", Buffer.from(hex.slice(1), "hex")), chunk("IDAT", rows), chunk("IEND", Buffer.alloc(0))])
}

/**
 * What an iPhone shows between the tap on the icon and the first paint, about a second and a half of white without one. It's
 * read once, when Tally is added to the Home Screen, so it isn't kept for offline. A plain colour: a logo would blink.
 */
const launchPictures = (): Plugin => ({
  name: "launch-pictures",
  transformIndexHtml: () =>
    SCREENS.map(([w, h, x]) => ({
      tag: "link",
      attrs: { rel: "apple-touch-startup-image", media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${x})`, href: `/launch/${w * x}x${h * x}.png` },
    })),
  generateBundle() {
    for (const [w, h, x] of SCREENS) this.emitFile({ type: "asset", fileName: `launch/${w * x}x${h * x}.png`, source: plain(w * x, h * x, NAVY) })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    launchPictures(),
    VitePWA({
      // A new deploy downloads in the background and waits until Update is tapped (src/app/updates.ts),
      // so nothing reloads mid-entry.
      registerType: "prompt",
      pwaAssets: { config: true, overrideManifestIcons: true },
      // Icons are for adding Tally to a phone. The app itself never opens them, so they stay out of the offline copy.
      includeManifestIcons: false,
      manifest: {
        name: "Tally",
        short_name: "Tally",
        description: "A money notebook that works offline and stays on your phone.",
        theme_color: NAVY,
        background_color: NAVY,
        display: "standalone",
        lang: "en-PH",
        categories: ["finance", "productivity"],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,webp,woff2}"],
        // The news is a request, not a page of the app.
        navigateFallbackDenylist: [/^\/api\//],
        // Inter only stands in for SF Pro off Apple devices: keep the subsets holding Latin text and the ₱ sign.
        globIgnores: ["**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*"],
      },
    }),
  ],
  // Safari 16 doesn't preload modules. There the service worker has them, so it needs no stand-in for it.
  // What the packages in it ask to be named by goes in a file beside it.
  build: { modulePreload: { polyfill: false }, license: { fileName: "licenses.md" } },
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
})
