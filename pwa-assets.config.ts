import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config"

// The cat runs off the bottom of a full-bleed navy tile, so a mask never leaves it cut off in the air, and its ears stay inside every
// mask there is. Full quality: with fewer colours its face is speckled.
const navy = { background: "#0B1426", fit: "contain" } as const

export default defineConfig({
  headLinkOptions: { preset: "2023" },
  preset: {
    ...minimal2023Preset,
    png: { compressionLevel: 9, quality: 100 },
    transparent: { ...minimal2023Preset.transparent, padding: 0 },
    maskable: { sizes: [512], padding: 0, resizeOptions: navy },
    apple: { sizes: [180], padding: 0, resizeOptions: navy },
  },
  images: ["public/logo.svg"],
})
