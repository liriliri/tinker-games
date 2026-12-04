import isMobile from 'licia/isMobile'

/** Coarse device class, as far as a web page can tell. */
export type DeviceKind = 'phone' | 'tablet' | 'desktop'

/** UA tokens that only tablets carry. */
const TABLET_UA = /\b(iPad|PlayBook|Silk|Kindle|Tablet)\b/i

/** OSes whose browsers tag phones with "Mobile" and leave it off tablets. */
const ANDROID_UA = /Android|HarmonyOS|OpenHarmony/i
const MOBILE_MARKER = /\b(Mobile|Phone)\b/i

/** iPadOS 13+ sends the desktop macOS UA, so only the UA shape is shared. */
const MAC_UA = /Macintosh/i

interface UserAgentData {
  mobile?: boolean
}

function readUserAgent(): string {
  if (typeof navigator === 'undefined') return ''
  return navigator.userAgent ?? ''
}

function readMaxTouchPoints(): number {
  if (typeof navigator === 'undefined') return 0
  return navigator.maxTouchPoints ?? 0
}

/**
 * True on phones. `licia/isMobile` reads the UA, which excludes tablets on
 * purpose; UA Client Hints answer the same question without string parsing
 * and win when the browser exposes them.
 */
export function isPhone(): boolean {
  if (typeof navigator === 'undefined') return false
  const uaData = (navigator as Navigator & { userAgentData?: UserAgentData })
    .userAgentData
  if (uaData?.mobile) return true
  return isMobile(readUserAgent())
}

/**
 * True on tablets. No single signal covers them, so the UA is combined with
 * touch points: UA tokens for older models, the missing "Mobile" marker for
 * Android, and touch points for iPadOS 13+ pretending to be a Mac.
 */
export function isTablet(): boolean {
  const ua = readUserAgent()
  if (!ua) return false
  if (TABLET_UA.test(ua)) return true
  // A real Mac reports no touch points; an iPad reports five.
  if (MAC_UA.test(ua) && readMaxTouchPoints() > 1) return true
  return ANDROID_UA.test(ua) && !MOBILE_MARKER.test(ua)
}

/** True when the primary pointer is a finger rather than a mouse. */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false
  if (readMaxTouchPoints() > 0) return true
  return window.matchMedia?.('(pointer: coarse)').matches ?? false
}

/**
 * The device class. Phone wins over tablet so UA Client Hints outrank the
 * UA heuristics, which misread some Android browsers as tablets.
 */
export function detectDeviceKind(): DeviceKind {
  if (isPhone()) return 'phone'
  if (isTablet()) return 'tablet'
  return 'desktop'
}

export function isTouchPrimary(): boolean {
  return isPhone() || isTablet()
}

export function usesTouchControls(): boolean {
  return isTouchPrimary() || isTouchDevice()
}
