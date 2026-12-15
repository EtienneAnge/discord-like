import { ref, computed } from 'vue'
import { defineStore } from 'pinia'

// Every call goes through the API gateway (nginx), which routes each path to its service.
// A service can still be reached directly by setting its own variable (e.g. VITE_AUTH_URL).
export const gatewayUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8080'
export const authUrl = import.meta.env.VITE_AUTH_URL ?? gatewayUrl
export const communityUrl = import.meta.env.VITE_COMMUNITY_URL ?? gatewayUrl
export const messagingUrl = import.meta.env.VITE_MESSAGING_URL ?? gatewayUrl
export const socialUrl = import.meta.env.VITE_SOCIAL_URL ?? gatewayUrl

export type Status = 'ONLINE' | 'IDLE' | 'DND' | 'OFFLINE'

export const useSessionStore = defineStore('session', () => {
  const token = ref(localStorage.getItem('token') ?? '')
  const refreshToken = ref(localStorage.getItem('refresh_token') ?? '')
  const userId = ref('')
  const username = ref('')
  const avatarUrl = ref<string | null>(null)
  // Unknown until the social service answers (see useStatus)
  const status = ref<Status | null>(null)
  const loggedIn = computed(() => token.value !== '')

  function save(pair: { token: string; refresh_token: string }) {
    token.value = pair.token
    refreshToken.value = pair.refresh_token
    localStorage.setItem('token', pair.token)
    localStorage.setItem('refresh_token', pair.refresh_token)
  }

  function clear() {
    token.value = ''
    refreshToken.value = ''
    localStorage.removeItem('token')
    localStorage.removeItem('refresh_token')
    userId.value = ''
    username.value = ''
    avatarUrl.value = null
    status.value = null
  }

  async function post(path: string, body: object) {
    const response = await fetch(`${authUrl}/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.detail)
    return data
  }

  async function register(username: string, email: string, password: string) {
    await post('register', { username, email, password })
  }

  async function login(email: string, password: string) {
    save(await post('login', { email, password }))
  }

  async function refresh() {
    try {
      const latest = localStorage.getItem('refresh_token') ?? ''
      save(await post('token', { grant_type: 'refresh_token', refresh_token: latest }))
      return true
    } catch {
      clear()
      return false
    }
  }

  let pending: Promise<boolean> | null = null

  function refreshOnce() {
    pending ??= refresh().finally(() => (pending = null))
    return pending
  }

  async function logout() {
    await authFetch(`${socialUrl}/status/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'OFFLINE' }),
    }).catch(() => {})
    const old = refreshToken.value
    clear()
    await fetch(`${authUrl}/auth/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: old }),
    }).catch(() => {})
  }

  async function authFetch(url: string, options: RequestInit = {}) {
    const send = () =>
      fetch(url, {
        ...options,
        headers: { ...options.headers, authorization: `Bearer ${token.value}` },
      })
    let response = await send()
    if (response.status === 401 && (await refreshOnce())) response = await send()
    return response
  }

  async function loadProfile() {
    const response = await authFetch(`${authUrl}/users/me`)
    if (!response.ok) return false
    const profile = await response.json()
    userId.value = profile.id
    username.value = profile.username
    avatarUrl.value = profile.avatarUrl
    return true
  }

  return { token, userId, username, avatarUrl, status, loggedIn, save, register, login, logout, authFetch, refreshOnce, loadProfile }
})
