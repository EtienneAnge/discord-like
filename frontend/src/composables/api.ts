import { useSessionStore } from '../stores/session'

// Calls one of our services with the user's token and returns the JSON body.
// Every service answers errors as problem+json: its `detail` becomes the error message.
export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const session = useSessionStore()
  const response = await session.authFetch(url, {
    ...init,
    headers: init.body ? { 'content-type': 'application/json' } : {},
  })
  const data = response.status === 204 ? null : await response.json()
  if (!response.ok) throw new Error(data?.detail ?? 'Erreur inattendue.')
  return data as T
}

export function errorMessage(error: unknown) {
  const offline = error instanceof TypeError || error instanceof SyntaxError
  return offline ? 'Service indisponible.' : (error as Error).message
}
