import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import { App } from "@/app/App"
import { watchUpdates } from "@/app/updates"
import { openNotebook } from "@/store/notebook"

openNotebook()
watchUpdates()
// Ask the phone to keep this app's data even when it runs low on space.
void navigator.storage?.persist?.().catch(() => {})

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
