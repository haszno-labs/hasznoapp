// What the workspace window's page is allowed. Beside copying, a request gets only the microphone, sound alone, and only for
// this window's own page: it asks after the owner's click. own: the asker is the window's main frame.

export function allowRequest(permission: string, own: boolean, mediaTypes?: readonly string[]): boolean {
  return permission === 'clipboard-sanitized-write' || permission === 'media' && own && mediaTypes?.length === 1 && mediaTypes[0] === 'audio'
}

export function allowCheck(permission: string, own: boolean, mediaType?: string): boolean {
  return permission !== 'media' || own && mediaType !== 'video'
}
