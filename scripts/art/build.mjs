// `npm run art`: renders Tally's pictures in Blender, then trims and packs them into public/art as small WebP files.
// Blender 5 has to be installed; set BLENDER to its path if it isn't found. `npm run art -- cat-hello food` redoes only
// those. The masters go to .art/, which git ignores.
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import sharp from "sharp"

const MASTERS = ".art"
const OUT = "public/art"
const only = process.argv.slice(2)
const skipRender = only[0] === "--pack"

const blender = [process.env.BLENDER, "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe", "/Applications/Blender.app/Contents/MacOS/Blender", "/usr/bin/blender"].find(
  (p) => p && existsSync(p)
)

await mkdir(MASTERS, { recursive: true })
await mkdir(OUT, { recursive: true })
if (!skipRender) {
  if (!blender) throw new Error("Blender wasn't found. Set BLENDER to its path.")
  const { status } = spawnSync(blender, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", "scripts/art/render.py", "--", path.resolve(MASTERS), ...only], {
    stdio: ["ignore", "ignore", "inherit"],
  })
  if (status !== 0) throw new Error("Blender stopped before finishing.")
}

const files = (await readdir(MASTERS)).filter((f) => f.endsWith(".png"))
const master = (name) => path.join(MASTERS, `${name}.png`)

/** Cuts away the empty border, squares it with a little air, and saves it at `size` pixels. */
async function pack(name, size, air = 0.03) {
  const { data, info } = await sharp(master(name)).trim({ background: "#00000000", threshold: 1 }).png().toBuffer({ resolveWithObject: true })
  const side = Math.ceil(Math.max(info.width, info.height) * (1 + air * 2))
  const [x, y] = [side - info.width, side - info.height]
  const clear = { r: 0, g: 0, b: 0, alpha: 0 }
  // Figures stand on the bottom edge, so different poses share one floor.
  const square = await sharp(data)
    .extend({ left: x >> 1, right: x - (x >> 1), top: y - Math.round(side * air), bottom: Math.round(side * air), background: clear })
    .png()
    .toBuffer()
  await sharp(square)
    .resize(size, size)
    .webp({ quality: 84, alphaQuality: 92, effort: 6 })
    .toFile(path.join(OUT, `${name}.webp`))
}

for (const file of files) {
  const name = file.slice(0, -4)
  if (name.startsWith("strip") || name === "face") continue
  await pack(name, name.startsWith("cat-") ? 480 : 144)
}

// The clips: every frame cropped the same, side by side. The first idle frame is also the still picture between clips.
const SIDE = 252
const frames = files.filter((f) => f.startsWith("strip")).sort()
if (frames.length) {
  let box = { left: Infinity, top: Infinity, right: 0, bottom: 0 }
  let width = 0
  for (const f of frames) {
    const { info } = await sharp(path.join(MASTERS, f)).trim({ background: "#00000000", threshold: 1 }).toBuffer({ resolveWithObject: true })
    width = (await sharp(path.join(MASTERS, f)).metadata()).width
    const [left, top] = [-info.trimOffsetLeft, -info.trimOffsetTop]
    box = { left: Math.min(box.left, left), top: Math.min(box.top, top), right: Math.max(box.right, left + info.width), bottom: Math.max(box.bottom, top + info.height) }
  }
  const side = Math.min(width, Math.max(box.right - box.left, box.bottom - box.top))
  // Its paws rest on the notebook's top line: no air below.
  const crop = { left: Math.max(0, Math.min(width - side, Math.round((box.left + box.right - side) / 2))), top: Math.max(0, box.bottom - side), width: side, height: side }
  const cell = (f) => sharp(path.join(MASTERS, f)).extract(crop).resize(SIDE, SIDE).png().toBuffer()
  for (const clip of ["idle", "wave"]) {
    const mine = frames.filter((f) => f.includes(clip))
    const cells = await Promise.all(mine.map(cell))
    await sharp({ create: { width: SIDE * mine.length, height: SIDE, channels: 4, background: "#00000000" } })
      .composite(cells.map((input, i) => ({ input, left: i * SIDE, top: 0 })))
      .webp({ quality: 80, alphaQuality: 90, effort: 6 })
      .toFile(path.join(OUT, `cat-${clip}-strip.webp`))
  }
  await sharp(await cell(frames[0]))
    .webp({ quality: 86 })
    .toFile(path.join(OUT, "cat-sit.webp"))
}

// The face: a round button in the app, and the icon on the home screen, over the app's own navy.
const face = await sharp(master("face")).resize(840, 840).png().toBuffer()
await sharp(face).resize(144, 144).webp({ quality: 88 }).toFile(path.join(OUT, "face.webp"))
const small = await sharp(face).resize(560, 560).png({ palette: true, quality: 92 }).toBuffer()
await writeFile(
  "public/logo.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><radialGradient id="g" cx="50%" cy="34%" r="80%"><stop offset="0" stop-color="#2b4272"/><stop offset="1" stop-color="#0b1426"/></radialGradient></defs><rect width="512" height="512" fill="url(#g)"/><image x="26" y="52" width="460" height="460" href="data:image/png;base64,${small.toString("base64")}"/></svg>\n`
)
console.log(`Packed ${files.length} masters into ${OUT}`)
