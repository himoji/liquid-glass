import { useRef, useState } from 'react'

/** copy(key, text) writes to the clipboard; `copied` holds the key for a moment so a button can say "Copied". */
export function useCopy() {
  const [copied, setCopied] = useState('')
  const timer = useRef(0)
  const copy = async (key, text) => {
    try { await navigator.clipboard.writeText(text) } catch { return }
    setCopied(key)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(''), 1400)
  }
  return [copied, copy]
}
