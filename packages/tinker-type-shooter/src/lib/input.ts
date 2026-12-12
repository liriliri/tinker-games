const CODE_LETTER = /^Key([A-Z])$/

/**
 * Returns the lowercase letter a key event types, or null.
 * Falls back to the physical key when a non-Latin layout or an IME swallows
 * event.key, so typing still works with a Chinese input method active.
 */
export function letterFromKey(event: KeyboardEvent): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  if (/^[a-zA-Z]$/.test(event.key)) return event.key.toLowerCase()
  const code = CODE_LETTER.exec(event.code)
  return code ? code[1].toLowerCase() : null
}
