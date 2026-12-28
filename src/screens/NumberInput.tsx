// A number to type, decimals included. inputMode="decimal" gives the iPhone keypad its decimal key.
import { useState, type CSSProperties } from 'react'
import { parseNumber } from '../lib/consistency.ts'

interface Props {
  id: string
  value: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  /** Its name, when there is no visible label. */
  label?: string
  /** Whole numbers up to 99 only: what comes after a point is left out. */
  whole?: boolean
  /** The up and down keys, 1 or -1. */
  onArrow?: (d: number) => void
  style?: CSSProperties
}

export function NumberInput({ id, value, onChange, placeholder, label, whole, onArrow, style }: Props) {
  // What was typed, so "2." survives until the next digit. A change from outside (+ and −) replaces it.
  const [typed, setTyped] = useState('')
  const text = parseNumber(typed).value === value ? typed : value === null ? '' : String(value)
  return (
    <input
      id={id}
      type="text"
      aria-label={label}
      inputMode={whole ? 'numeric' : 'decimal'}
      autoComplete="off"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        const next = parseNumber(whole ? e.target.value.replace(/[.,].*$/, '').replace(/\D/g, '').slice(0, 2) : e.target.value)
        setTyped(next.text)
        onChange(next.value)
      }}
      onKeyDown={(e) => {
        const d = !onArrow ? 0 : e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
        if (!d) return
        e.preventDefault()
        onArrow!(d)
      }}
      style={style}
    />
  )
}
