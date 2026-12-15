import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRealtimeClient, type ChannelListener, type MessageEvent } from '../useRealtime'

// Faux WebSocket : le test décide quand il s'ouvre, ce qu'il reçoit et quand il se coupe.
class FakeSocket {
  readyState = 0
  sent: Record<string, unknown>[] = []
  closedWith?: number
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close(code: number) {
    this.closedWith = code
    this.readyState = 3
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  drop(code = 1006) {
    this.readyState = 3
    this.onclose?.({ code })
  }
}

const URL = 'ws://gateway.test/ws'
const general = 'channel-general'
const random = 'channel-random'
const event = (channelId: string): MessageEvent => ({
  type: 'message.created',
  message: {
    id: 'm1',
    channelId,
    authorId: 'ana',
    content: 'Bonjour',
    createdAt: '',
    editedAt: null,
  },
})
const inFiveMinutes = () => new Date(Date.now() + 300_000).toISOString()

function setup({ refresh = async () => true } = {}) {
  const sockets: FakeSocket[] = []
  let token = 'token-1'
  const refreshSpy = vi.fn<() => Promise<boolean>>(async () => {
    const ok = await refresh()
    if (ok) token = `token-${Number(token.split('-')[1]) + 1}`
    else token = ''
    return ok
  })
  const client = createRealtimeClient({
    url: URL,
    token: () => token,
    refresh: refreshSpy,
    createSocket: (url) => {
      const socket = new FakeSocket(url)
      sockets.push(socket)
      return socket as unknown as WebSocket
    },
    random: () => 1, // Sans hasard : délais exacts de 1 s, 2 s, 4 s…
  })
  const last = () => sockets[sockets.length - 1]!
  const lastSent = () => last().sent[last().sent.length - 1]
  // Ouvre la dernière connexion et répond comme le serveur à l'authentification.
  const accept = () => {
    last().open()
    last().receive({ type: 'ready', expiresAt: inFiveMinutes() })
  }
  return {
    client,
    sockets,
    last,
    lastSent,
    accept,
    refresh: refreshSpy,
    setToken: (t: string) => (token = t),
  }
}

function listener(): ChannelListener & { events: MessageEvent[]; subscribed: number } {
  const l = {
    events: [] as MessageEvent[],
    subscribed: 0,
    onSubscribed: () => void l.subscribed++,
    onEvent: (e: MessageEvent) => void l.events.push(e),
  }
  return l
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('createRealtimeClient', () => {
  it('se connecte au premier abonnement et envoie le token dans le premier message, pas dans l’URL', () => {
    const { client, sockets, last } = setup()

    client.subscribe(general, listener())
    expect(client.status.value).toBe('connecting')
    last().open()

    expect(sockets).toHaveLength(1)
    expect(last().url).toBe(URL)
    expect(last().sent[0]).toEqual({ type: 'auth', token: 'token-1' })
  })

  it('s’abonne une fois authentifié, puis transmet les événements au bon channel seulement', () => {
    const { client, last, accept } = setup()
    const onGeneral = listener()
    const onRandom = listener()
    client.subscribe(general, onGeneral)
    client.subscribe(random, onRandom)

    accept()
    expect(client.status.value).toBe('online')
    expect(last().sent.slice(1)).toEqual([
      { type: 'subscribe', channelId: general },
      { type: 'subscribe', channelId: random },
    ])

    last().receive({ type: 'subscribed', channelId: general })
    last().receive(event(general))
    expect(onGeneral.subscribed).toBe(1)
    expect(onGeneral.events).toEqual([event(general)])
    expect(onRandom.events).toEqual([])
  })

  it('se désabonne quand le dernier écouteur d’un channel part', () => {
    const { client, last, lastSent, accept } = setup()
    const first = listener()
    const second = listener()
    const stopFirst = client.subscribe(general, first)
    const stopSecond = client.subscribe(general, second)
    accept()

    stopFirst()
    expect(last().sent.some((m) => m.type === 'unsubscribe')).toBe(false)
    stopSecond()
    expect(lastSent()).toEqual({ type: 'unsubscribe', channelId: general })

    last().receive(event(general))
    expect(second.events).toEqual([])
  })

  it('après une coupure, attend 1 s, 2 s, 4 s… (30 s au plus) avant chaque nouvel essai', () => {
    const { client, sockets, last, accept } = setup()
    client.subscribe(general, listener())
    accept()

    last().drop()
    expect(client.status.value).toBe('reconnecting')
    const waits: number[] = []
    for (let i = 0; i < 7; i++) {
      const before = sockets.length
      let waited = 0
      while (sockets.length === before) {
        vi.advanceTimersByTime(500)
        waited += 500
      }
      waits.push(waited)
      last().drop() // Le service est toujours arrêté.
    }

    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000])
  })

  it('une fois reconnecté, se réabonne à ses channels pour rattraper les messages manqués', () => {
    const { client, last, accept } = setup()
    const onGeneral = listener()
    client.subscribe(general, onGeneral)
    accept()
    last().receive({ type: 'subscribed', channelId: general })

    last().drop()
    vi.advanceTimersByTime(1000)
    accept()
    last().receive({ type: 'subscribed', channelId: general })

    expect(client.status.value).toBe('online')
    expect(last().sent).toContainEqual({ type: 'subscribe', channelId: general })
    expect(onGeneral.subscribed).toBe(2)
  })

  it('le délai repart de 1 s après une reconnexion réussie', () => {
    const { client, sockets, last, accept } = setup()
    client.subscribe(general, listener())
    accept()
    last().drop()
    vi.advanceTimersByTime(1000)
    last().drop()
    vi.advanceTimersByTime(2000)
    accept()

    last().drop()
    const before = sockets.length
    vi.advanceTimersByTime(1000)
    expect(sockets.length).toBe(before + 1)
  })

  it('token refusé (4001) : en demande un nouveau puis se reconnecte tout de suite avec', async () => {
    const { client, last, accept, refresh } = setup()
    client.subscribe(general, listener())
    accept()

    last().drop(4001)
    await vi.advanceTimersByTimeAsync(0)
    last().open()

    expect(refresh).toHaveBeenCalledOnce()
    expect(last().sent[0]).toEqual({ type: 'auth', token: 'token-2' })
  })

  it('token encore refusé juste après : attend avant de réessayer, sans boucle immédiate', async () => {
    const { client, sockets, last, accept } = setup()
    client.subscribe(general, listener())
    accept()
    last().drop(4001)
    await vi.advanceTimersByTimeAsync(0)
    last().open()

    last().drop(4001)
    await vi.advanceTimersByTimeAsync(0)
    const before = sockets.length
    await vi.advanceTimersByTimeAsync(1500)
    expect(sockets.length).toBe(before)
    await vi.advanceTimersByTimeAsync(500)
    expect(sockets.length).toBe(before + 1)
  })

  it('session terminée (renouvellement impossible) : s’arrête sans se reconnecter', async () => {
    const { client, sockets, last, accept } = setup({ refresh: async () => false })
    client.subscribe(general, listener())
    accept()

    last().drop(4001)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(sockets).toHaveLength(1)
    expect(client.status.value).toBe('offline')
  })

  it('renouvelle le token une minute avant son expiration, sur la même connexion', async () => {
    const { client, sockets, lastSent, accept, refresh } = setup()
    client.subscribe(general, listener())
    accept()

    await vi.advanceTimersByTimeAsync(239_000)
    expect(refresh).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)

    expect(refresh).toHaveBeenCalledOnce()
    expect(lastSent()).toEqual({ type: 'auth', token: 'token-2' })
    expect(sockets).toHaveLength(1)
  })

  it('renew() n’envoie le token que s’il a changé (renouvelé par un appel REST)', () => {
    const { client, last, accept, setToken, lastSent } = setup()
    client.subscribe(general, listener())
    accept()
    const sent = last().sent.length

    client.renew()
    expect(last().sent).toHaveLength(sent)

    setToken('token-from-rest')
    client.renew()
    expect(lastSent()).toEqual({ type: 'auth', token: 'token-from-rest' })
  })

  it('abonnement refusé faute de service : réessaie après 5 s ; channel introuvable : ne réessaie pas', () => {
    const { client, last, accept } = setup()
    client.subscribe(general, listener())
    client.subscribe(random, listener())
    accept()
    const subscribes = () =>
      last()
        .sent.filter((m) => m.type === 'subscribe')
        .map((m) => m.channelId)

    last().receive({ type: 'error', code: 'unavailable', channelId: general })
    last().receive({ type: 'error', code: 'channel_not_found', channelId: random })
    vi.advanceTimersByTime(5000)

    expect(subscribes()).toEqual([general, random, general])
  })

  it('après une déconnexion puis une reconnexion de l’utilisateur, le direct repart', () => {
    const { client, sockets, accept } = setup()
    const stopListening = client.subscribe(general, listener())
    accept()
    client.stop()
    stopListening()

    client.subscribe(general, listener()) // L'utilisateur se reconnecte et rouvre le channel.

    expect(sockets).toHaveLength(2)
    expect(client.status.value).toBe('connecting')
  })

  it('déconnexion pendant le renouvellement du token : ne rouvre pas de connexion', async () => {
    let finishRefresh!: (ok: boolean) => void
    const { client, sockets, last, accept } = setup({
      refresh: () => new Promise<boolean>((resolve) => (finishRefresh = resolve)),
    })
    client.subscribe(general, listener())
    accept()

    last().drop(4001)
    client.stop() // L'utilisateur se déconnecte avant la fin du renouvellement.
    finishRefresh(true)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(sockets).toHaveLength(1)
  })

  it('stop() (déconnexion) ferme la connexion normalement et ne se reconnecte plus', () => {
    const { client, sockets, last, accept } = setup()
    client.subscribe(general, listener())
    accept()

    client.stop()
    last().drop(1000)
    vi.advanceTimersByTime(60_000)

    expect(last().closedWith).toBe(1000)
    expect(sockets).toHaveLength(1)
    expect(client.status.value).toBe('offline')
  })
})
