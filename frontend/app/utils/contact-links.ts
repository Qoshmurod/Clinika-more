/**
 * Contact panel links (spec §9). Pure functions: they only ever return `https:` / `tel:` URLs or null,
 * so a super admin typing `javascript:...` can never produce a clickable script.
 */

const HOST_PREFIX = /^(?:https?:\/\/)?(?:www\.)?/i

/** `@user`, `user`, `t.me/user`, `https://t.me/user` → `user` (handle or path), else null. */
function handleFrom(value: string, hosts: string[], pattern: RegExp, bareDots = false): string | null {
  let v = value.trim()
  if (!v) return null
  if (v.startsWith('@')) v = v.slice(1)
  else if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:\/\//i.test(v)) return null
  else {
    const stripped = v.replace(HOST_PREFIX, '')
    const host = hosts.find((h) => stripped.toLowerCase().startsWith(`${h}/`))
    if (host) v = stripped.slice(host.length + 1)
    else if (stripped !== v || stripped.includes('/') || (!bareDots && stripped.includes('.'))) return null
  }
  v = v.split(/[?#]/)[0]!.replace(/\/+$/, '')
  return pattern.test(v) ? v : null
}

export function toTelegramUrl(value: string): string | null {
  const handle = handleFrom(value, ['t.me', 'telegram.me'], /^[A-Za-z0-9_+][A-Za-z0-9_+/-]{2,63}$/)
  return handle ? `https://t.me/${handle}` : null
}

export function toInstagramUrl(value: string): string | null {
  const handle = handleFrom(value, ['instagram.com'], /^[A-Za-z0-9_.]{1,30}$/, true)
  return handle ? `https://instagram.com/${handle}` : null
}

export function toTelUrl(value: string): string | null {
  const v = value.trim()
  if (!/^\+?[\d\s().-]{5,25}$/.test(v)) return null
  const digits = v.replace(/\D/g, '')
  if (digits.length < 5 || digits.length > 15) return null
  return `tel:${v.startsWith('+') ? '+' : ''}${digits}`
}
