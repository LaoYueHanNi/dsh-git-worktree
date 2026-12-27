import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 演示舞台的步进器：进入视口后按 durations 自动循环推进；
 * 用户手动点选步骤后暂停自动播放，点击「重播」恢复。
 */
export function useStepper(durations: number[], active: boolean) {
  const [step, setStep] = useState(0)
  const [auto, setAuto] = useState(true)
  const [cycle, setCycle] = useState(0)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    window.clearTimeout(timer.current)
    if (!active || !auto) return
    const ms = durations[step] ?? 3000
    timer.current = window.setTimeout(() => {
      setStep((s) => {
        const next = (s + 1) % durations.length
        if (next === 0) setCycle((c) => c + 1)
        return next
      })
    }, ms)
    return () => window.clearTimeout(timer.current)
  }, [step, auto, active, durations])

  const goTo = useCallback((s: number) => {
    setAuto(false)
    setStep(s)
    setCycle((c) => c + 1)
  }, [])

  const replay = useCallback(() => {
    setAuto(true)
    setStep(0)
    setCycle((c) => c + 1)
  }, [])

  return { step, auto, cycle, goTo, replay, duration: durations[step] ?? 3000 }
}
