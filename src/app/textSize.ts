// An iPhone's text size setting never reaches rem by itself: only the system's own body style follows it, 17px at the usual
// setting. This hands it to the root, so everything in rem grows with it. Never smaller, and up to twice as large, which is
// as far as the screens were checked.
const USUAL = 17
const MOST = 2

export function followTextSize() {
  // Only iPhone and iPad have this one. On a Mac the same style is 13px, whatever anyone chose.
  if (!CSS.supports("-webkit-touch-callout", "none")) return
  const probe = document.createElement("span")
  probe.style.font = "-apple-system-body"
  document.body.append(probe)
  const fit = () => {
    const times = parseFloat(getComputedStyle(probe).fontSize) / USUAL
    document.documentElement.style.fontSize = `${Math.min(MOST, Math.max(1, times || 1)) * 100}%`
  }
  fit()
  document.addEventListener("visibilitychange", fit) // it's changed in the phone's Settings, with Tally in the background
}
