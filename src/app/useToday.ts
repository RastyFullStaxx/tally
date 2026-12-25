import { useEffect, useState } from "react"

import { localDate } from "@/lib/dates"

/** Today's date, turning over at midnight and when iOS brings the app back the next morning. */
export function useToday() {
  const [today, setToday] = useState(() => localDate())
  useEffect(() => {
    const check = () => setToday(localDate())
    const midnight = new Date()
    midnight.setHours(24, 0, 1, 0)
    const timer = setTimeout(check, midnight.getTime() - Date.now())
    document.addEventListener("visibilitychange", check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", check)
    }
  }, [today])
  return today
}
