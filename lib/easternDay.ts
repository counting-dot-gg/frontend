import { useEffect, useState } from 'react'
import { zoneMidnight } from '@/app/stats/relative'

const DAY_CHECK_MS = 60_000

export const easternToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

export function dayStart(day: string, plus = 0) {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + plus))
  return zoneMidnight({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() })
}

export function useEasternDay() {
  const [day, setDay] = useState(easternToday)
  useEffect(() => {
    const id = setInterval(() => setDay(easternToday()), DAY_CHECK_MS)
    return () => clearInterval(id)
  }, [])
  return day
}
