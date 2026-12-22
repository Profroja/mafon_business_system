/**
 * After an update the old app may ask for page files that no longer exist on the server.
 * Reload once to get the new version (at most once a minute, so a real outage cannot loop).
 */
export function isStaleChunk(err: unknown) {
  const msg = String((err as { message?: string })?.message ?? err)
  return /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|error loading dynamically|Unable to preload CSS/i.test(msg)
}

export function reloadForNewVersion() {
  try {
    const last = Number(sessionStorage.getItem('mafon-reload') || 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem('mafon-reload', String(Date.now()))
  } catch {
    /* storage blocked: reload anyway */
  }
  window.location.reload()
  return true
}
