import { create } from 'zustand'

/**
 * The company name shown across the system (sidebar, login, page title, reports, receipts).
 * It comes from Settings → Company Information, so one installation can serve any company.
 * Kept in localStorage so the login page shows the right name at once.
 */
const KEY = 'mafon-brand'
const DEFAULT = 'MAFON TANZANIA LIMITED'

const saved = () => {
  try {
    return localStorage.getItem(KEY) || DEFAULT
  } catch {
    return DEFAULT
  }
}

export const useBrand = create<{ name: string }>(() => ({ name: saved() }))

export function setBrand(name: string) {
  const n = name.trim() || DEFAULT
  try {
    localStorage.setItem(KEY, n)
  } catch {
    /* private mode */
  }
  useBrand.setState({ name: n })
  document.title = `${titleCase(n)} – ERP`
}

/** current name, for code outside React (reports) */
export const brandName = () => useBrand.getState().name

/** "MAFON TANZANIA LIMITED" → { main: 'MAFON', rest: 'TANZANIA LIMITED', initial: 'M' } */
export function brandParts(name: string) {
  const words = name.trim().split(/\s+/)
  return { main: words[0] ?? '', rest: words.slice(1).join(' '), initial: (words[0]?.[0] ?? '').toUpperCase() }
}

export const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())

/** load the name before login (public endpoint) */
export async function loadBrand() {
  try {
    const r = await fetch('/api/brand', { credentials: 'same-origin' })
    if (r.ok) setBrand((await r.json()).name)
  } catch {
    /* offline: keep the saved name */
  }
}

document.title = `${titleCase(saved())} – ERP`
