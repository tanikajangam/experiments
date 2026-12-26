// A number to type, decimals included. inputMode="decimal" gives the iPhone keypad its decimal key.
import { useState, type CSSProperties } from 'react'
import { parseNumber } from '../lib/consistency.ts'

interface Props {
  id: string
  value: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  style?: CSSProperties
}

export function NumberInput({ id, value, onChange, placeholder, style }: Props) {
  // What was typed, so "2." survives until the next digit. A change from outside (+ and −) replaces it.
  const [typed, setTyped] = useState('')
  const text = parseNumber(typed).value === value ? typed : value === null ? '' : String(value)
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        const next = parseNumber(e.target.value)
        setTyped(next.text)
        onChange(next.value)
      }}
      style={style}
    />
  )
}
