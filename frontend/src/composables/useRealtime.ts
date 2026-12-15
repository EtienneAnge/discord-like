import { effectScope, ref, watch, type Ref } from 'vue'
import { gatewayUrl, useSessionStore } from '../stores/session'
import type { Message } from './useMessages'

// Le service realtime, derrière la gateway : http://localhost:8080 → ws://localhost:8080/ws.
// Il peut aussi être joint directement avec VITE_REALTIME_URL (ex. ws://localhost:3005/ws).
export const realtimeUrl: string =
  import.meta.env.VITE_REALTIME_URL ?? `${gatewayUrl.replace(/^http/, 'ws')}/ws`

// Ce que le service realtime envoie pour un message : le même format que l'API REST.
export type MessageEvent =
  | { type: 'message.created' | 'message.updated'; message: Message }
  | { type: 'message.deleted'; message: Pick<Message, 'id' | 'channelId'> }

export interface ChannelListener {
  // L'abonnement est actif : tout message publié à partir de maintenant arrivera.
  // C'est le moment de recharger la dernière page, pour rattraper ce qui a pu être manqué.
  onSubscribed(): void
  onEvent(event: MessageEvent): void
}

export type RealtimeStatus = 'offline' | 'connecting' | 'online' | 'reconnecting'

export interface RealtimeOptions {
  url: string
  // Le token d'accès actuel ('' = déconnecté).
  token: () => string
  // Demande un nouveau token au service auth. false : la session est terminée.
  refresh: () => Promise<boolean>
  // Remplaçables dans les tests.
  createSocket?: (url: string) => WebSocket
  random?: () => number
}

// Codes de fermeture du service realtime (voir backend/src/realtime/protocol.ts).
const UNAUTHORIZED = 4001
const NORMAL = 1000
// Délai de reconnexion : 1 s, 2 s, 4 s… jusqu'à 30 s, avec une part de hasard pour que tous
// les navigateurs ne se reconnectent pas à la même seconde après un redémarrage du service.
const BASE_DELAY_MS = 1000
const MAX_DELAY_MS = 30_000
// Le token est renouvelé une minute avant son expiration.
const RENEW_BEFORE_MS = 60_000
// Abonnement refusé faute de service disponible : on réessaie après ce délai.
const RESUBSCRIBE_MS = 5000

// Une seule connexion WebSocket pour toute l'application, partagée par les channels ouverts.
export function createRealtimeClient({
  url,
  token,
  refresh,
  createSocket = (address) => new WebSocket(address),
  random = Math.random,
}: RealtimeOptions) {
  const status: Ref<RealtimeStatus> = ref('offline')
  const listeners = new Map<string, Set<ChannelListener>>()
  let socket: WebSocket | null = null
  let ready = false
  // Dernier token envoyé : un renouvellement n'envoie un token que s'il a changé.
  let sentToken = ''
  let attempts = 0
  let running = false
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let renewTimer: ReturnType<typeof setTimeout> | undefined
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()

  const send = (message: object) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function sendToken() {
    sentToken = token()
    if (sentToken) send({ type: 'auth', token: sentToken })
  }

  function connect() {
    clearTimeout(reconnectTimer)
    if (!running || !token()) return
    ready = false
    status.value = attempts === 0 && status.value !== 'reconnecting' ? 'connecting' : 'reconnecting'
    const current = createSocket(url)
    socket = current
    // Premier message : le token. Jamais dans l'URL, qui finit dans les logs.
    current.onopen = () => sendToken()
    current.onmessage = (frame) => {
      if (current === socket) receive(JSON.parse(String(frame.data)))
    }
    current.onclose = (event) => {
      if (current === socket) closed(event.code)
    }
  }

  function receive(message: { type: string } & Record<string, unknown>) {
    if (message.type === 'ready') {
      attempts = 0
      // Renouvellement du token avant son expiration. Pendant la première authentification
      // comme après un renouvellement, le serveur renvoie `ready` avec la nouvelle expiration.
      clearTimeout(renewTimer)
      const delay = Date.parse(String(message.expiresAt)) - Date.now() - RENEW_BEFORE_MS
      renewTimer = setTimeout(() => void renewNow(), Math.max(delay, 5000))
      if (!ready) {
        ready = true
        status.value = 'online'
        // Après une (re)connexion, on se réabonne à tous les channels ouverts.
        for (const channelId of listeners.keys()) send({ type: 'subscribe', channelId })
      }
      return
    }
    const channelId = (message.channelId ??
      (message.message as { channelId?: string } | undefined)?.channelId) as string | undefined
    const channel = channelId ? listeners.get(channelId) : undefined
    if (!channelId || !channel) return
    if (message.type === 'subscribed') {
      for (const listener of channel) listener.onSubscribed()
    } else if (message.type === 'error') {
      // Service indisponible : on réessaie plus tard. channel_not_found : l'accès a été perdu,
      // l'affichage du channel (REST) le signalera, il n'y a rien à réessayer.
      if (message.code === 'unavailable') {
        clearTimeout(retryTimers.get(channelId))
        retryTimers.set(
          channelId,
          setTimeout(() => {
            if (listeners.has(channelId) && ready) send({ type: 'subscribe', channelId })
          }, RESUBSCRIBE_MS),
        )
      }
    } else if (message.type.startsWith('message.')) {
      for (const listener of channel) listener.onEvent(message as unknown as MessageEvent)
    }
  }

  async function closed(code: number) {
    socket = null
    ready = false
    clearTimeout(renewTimer)
    if (!running) {
      status.value = 'offline'
      return
    }
    status.value = 'reconnecting'
    // Token refusé ou expiré (ex. ordinateur en veille) : on en demande un nouveau avant de
    // se reconnecter. Si la session est terminée, on arrête.
    if (code === UNAUTHORIZED && !(await refresh())) return stop()
    if (!running) return // Déconnexion pendant le renouvellement.
    // Juste après un token expiré, on se reconnecte tout de suite. Sinon (service arrêté,
    // ou token encore refusé), on attend de plus en plus longtemps.
    const immediate = code === UNAUTHORIZED && attempts === 0
    const delay = Math.min(BASE_DELAY_MS * 2 ** attempts, MAX_DELAY_MS) * (0.5 + random() / 2)
    attempts++
    reconnectTimer = setTimeout(connect, immediate ? 0 : delay)
  }

  async function renewNow() {
    if (!(await refresh())) return stop()
    renew()
  }

  // Envoie le token actuel s'il a changé (renouvelé ici, ou par un appel REST qui a reçu un 401).
  function renew() {
    if (ready && token() && token() !== sentToken) sendToken()
  }

  function start() {
    if (running) return
    running = true
    attempts = 0
    connect()
  }

  // Déconnexion de l'utilisateur : on ferme sans chercher à se reconnecter.
  function stop() {
    running = false
    clearTimeout(reconnectTimer)
    clearTimeout(renewTimer)
    for (const timer of retryTimers.values()) clearTimeout(timer)
    retryTimers.clear()
    const current = socket
    socket = null
    ready = false
    sentToken = ''
    status.value = 'offline'
    current?.close(NORMAL)
  }

  function subscribe(channelId: string, listener: ChannelListener) {
    let channel = listeners.get(channelId)
    if (!channel) {
      channel = new Set()
      listeners.set(channelId, channel)
      if (ready) send({ type: 'subscribe', channelId })
    }
    channel.add(listener)
    start()

    return () => {
      channel.delete(listener)
      if (channel.size > 0 || listeners.get(channelId) !== channel) return
      listeners.delete(channelId)
      clearTimeout(retryTimers.get(channelId))
      retryTimers.delete(channelId)
      send({ type: 'unsubscribe', channelId })
    }
  }

  return { status, start, stop, renew, subscribe }
}

export type RealtimeClient = ReturnType<typeof createRealtimeClient>

let shared: RealtimeClient | undefined

// La connexion partagée de l'application, liée à la session : elle suit le token
// (envoyé à nouveau quand il est renouvelé) et se ferme à la déconnexion.
export function useRealtime(): RealtimeClient {
  if (shared) return shared
  const session = useSessionStore()
  const client = createRealtimeClient({
    url: realtimeUrl,
    token: () => session.token,
    refresh: () => session.refreshOnce(),
  })
  // Portée détachée : cette surveillance vit aussi longtemps que l'application,
  // pas seulement que le composant qui a ouvert la connexion en premier.
  effectScope(true).run(() => {
    watch(
      () => session.token,
      (token) => (token ? client.renew() : client.stop()),
    )
  })
  shared = client
  return client
}
