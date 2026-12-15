import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { apiRequest } from '../api'
import { applyEvent, mergeMessages, PAGE_SIZE, useMessages, type Message } from '../useMessages'
import type { ChannelListener, MessageEvent } from '../useRealtime'

// L'API REST et la connexion temps réel sont remplacées : le test décide de leurs réponses.
vi.mock('../api', () => ({
  apiRequest: vi.fn<(url: string, init?: RequestInit) => Promise<unknown>>(),
  errorMessage: (error: Error) => error.message,
}))
const realtime = vi.hoisted(() => ({
  listeners: new Map<string, ChannelListener>(),
  unsubscribed: [] as string[],
}))
vi.mock('../useRealtime', async () => {
  const { ref } = await import('vue')
  return {
    useRealtime: () => ({
      status: ref('online'),
      subscribe(channelId: string, listener: ChannelListener) {
        realtime.listeners.set(channelId, listener)
        return () => {
          realtime.listeners.delete(channelId)
          realtime.unsubscribed.push(channelId)
        }
      },
    }),
  }
})

// Ids sort like UUIDv7: a higher number is a newer message
const message = (n: number, content = `message ${n}`): Message => ({
  id: `0190a8f0-0000-7000-8000-${String(n).padStart(12, '0')}`,
  channelId: 'channel',
  authorId: 'author',
  content,
  createdAt: '2026-12-14T10:00:00Z',
  editedAt: null,
})
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => message(from + i))
const ids = (list: Message[]) => list.map((m) => Number(m.id.slice(-12)))

describe('mergeMessages', () => {
  it('shows messages oldest first, whatever order the API sends them in', () => {
    expect(ids(mergeMessages([], [message(3), message(1), message(2)], true))).toEqual([1, 2, 3])
  })

  it('adds new messages and updates edited ones', () => {
    const merged = mergeMessages(range(1, 2), [message(1), message(2, 'edited'), message(3)], true)
    expect(ids(merged)).toEqual([1, 2, 3])
    expect(merged[1]!.content).toBe('edited')
  })

  it('removes a message deleted from a channel that fits in one page', () => {
    expect(ids(mergeMessages(range(1, 3), [message(1), message(3)], true))).toEqual([1, 3])
  })

  it('removes every message when the channel became empty', () => {
    expect(mergeMessages(range(1, 3), [], true)).toEqual([])
  })

  it('keeps older pages loaded before the latest page', () => {
    const latest = range(11, 10 + PAGE_SIZE)
    expect(ids(mergeMessages(range(1, 10 + PAGE_SIZE), latest, true))).toEqual(
      ids(range(1, 10 + PAGE_SIZE)),
    )
  })

  it('does not remove anything when adding an older page', () => {
    expect(ids(mergeMessages(range(5, 6), [message(1)]))).toEqual([1, 5, 6])
  })
})

const created = (m: Message): MessageEvent => ({ type: 'message.created', message: m })

describe('applyEvent', () => {
  it('ajoute un nouveau message, modifie un message affiché, retire un message supprimé', () => {
    let list = applyEvent(range(1, 2), created(message(3)))
    list = applyEvent(list, { type: 'message.updated', message: message(2, 'modifié') })
    list = applyEvent(list, {
      type: 'message.deleted',
      message: { id: message(1).id, channelId: 'channel' },
    })

    expect(ids(list)).toEqual([2, 3])
    expect(list[0]!.content).toBe('modifié')
  })

  it('ignore la modification d’un message plus ancien que ceux affichés (pas de trou dans la liste)', () => {
    expect(ids(applyEvent(range(5, 6), { type: 'message.updated', message: message(1) }))).toEqual([
      5, 6,
    ])
  })

  it('reçoit deux fois le même message (envoyé ici, puis reçu en direct) sans doublon', () => {
    expect(ids(applyEvent(range(1, 3), created(message(3))))).toEqual([1, 2, 3])
  })
})

describe('useMessages', () => {
  // Réponses de l'API REST, que le test délivre quand il veut.
  let pending: { method: string; resolve: (page: unknown) => void }[]
  const scopes: ReturnType<typeof effectScope>[] = []

  beforeEach(() => {
    pending = []
    realtime.listeners.clear()
    realtime.unsubscribed.length = 0
    vi.mocked(apiRequest).mockClear()
    vi.mocked(apiRequest).mockImplementation(
      (_url, init) =>
        new Promise((resolve) =>
          pending.push({
            method: init?.method ?? 'GET',
            resolve: resolve as (page: unknown) => void,
          }),
        ),
    )
  })
  afterEach(() => {
    scopes.splice(0).forEach((scope) => scope.stop())
    vi.useRealTimers()
  })

  function open(channelId: string) {
    const id = ref(channelId)
    const scope = effectScope()
    scopes.push(scope)
    return { id, scope, ...scope.run(() => useMessages(id))! }
  }
  // Répond à la plus ancienne requête en attente de cette méthode (GET par défaut).
  async function answer(body: unknown, method = 'GET') {
    const index = pending.findIndex((request) => request.method === method)
    pending.splice(index, 1)[0]!.resolve(body)
    await nextTick()
  }

  it('charge la dernière page par REST et s’abonne au channel en direct', async () => {
    const chat = open('channel')
    expect(chat.loading.value).toBe(true)

    await answer(range(1, PAGE_SIZE))

    expect(ids(chat.messages.value)).toEqual(ids(range(1, PAGE_SIZE)))
    expect(chat.hasOlder.value).toBe(true)
    expect(chat.loading.value).toBe(false)
    expect(realtime.listeners.has('channel')).toBe(true)
  })

  it('affiche en direct les messages envoyés, modifiés et supprimés par les autres', async () => {
    const chat = open('channel')
    await answer(range(1, 2))
    const live = realtime.listeners.get('channel')!

    live.onEvent(created(message(3)))
    live.onEvent({ type: 'message.updated', message: message(1, 'modifié') })
    live.onEvent({ type: 'message.deleted', message: { id: message(2).id, channelId: 'channel' } })

    expect(ids(chat.messages.value)).toEqual([1, 3])
    expect(chat.messages.value[0]!.content).toBe('modifié')
  })

  it('à chaque abonnement actif, recharge la dernière page pour rattraper ce qui a été manqué', async () => {
    const chat = open('channel')
    await answer(range(1, 3))

    // Pendant une coupure : le message 2 a été supprimé et le 4 envoyé.
    realtime.listeners.get('channel')!.onSubscribed()
    await answer([message(1), message(3), message(4)])

    expect(ids(chat.messages.value)).toEqual([1, 3, 4])
  })

  it('un message reçu en direct pendant ce rechargement n’est pas effacé par la page, lue avant lui', async () => {
    const chat = open('channel')
    await answer(range(1, 2))
    const live = realtime.listeners.get('channel')!

    live.onSubscribed() // Rechargement demandé…
    live.onEvent(created(message(3))) // …un message arrive en direct…
    live.onEvent({ type: 'message.deleted', message: { id: message(1).id, channelId: 'channel' } })
    await answer(range(1, 2)) // …puis la page, lue avant ces deux changements.

    expect(ids(chat.messages.value)).toEqual([2, 3])
  })

  it('un message envoyé par l’utilisateur pendant un rechargement reste affiché', async () => {
    const chat = open('channel')
    await answer(range(1, 2))
    realtime.listeners.get('channel')!.onSubscribed()

    const sending = chat.send('Bonjour')
    await answer(message(3), 'POST') // Réponse du POST, avant celle du rechargement.
    await sending
    await answer(range(1, 2))

    expect(ids(chat.messages.value)).toEqual([1, 2, 3])
  })

  it('ne rafraîchit plus le channel à intervalle régulier (plus de polling)', async () => {
    vi.useFakeTimers()
    open('channel')
    await answer(range(1, 2))

    await vi.advanceTimersByTimeAsync(60_000)

    expect(apiRequest).toHaveBeenCalledOnce()
  })

  it('changer de channel : se désabonne de l’ancien, et ignore sa réponse arrivée en retard', async () => {
    const chat = open('channel')
    chat.id.value = 'other'
    await nextTick()

    expect(realtime.unsubscribed).toEqual(['channel'])
    expect(realtime.listeners.has('other')).toBe(true)
    await answer(range(1, 2)) // Réponse tardive pour l'ancien channel.
    expect(chat.messages.value).toEqual([])
    await answer([message(7)])
    expect(ids(chat.messages.value)).toEqual([7])
  })

  it('se désabonne quand le composant est détruit', () => {
    const chat = open('channel')
    chat.scope.stop()

    expect(realtime.unsubscribed).toEqual(['channel'])
  })
})
