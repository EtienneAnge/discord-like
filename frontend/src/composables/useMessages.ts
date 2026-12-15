import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { messagingUrl } from '../stores/session'
import { apiRequest, errorMessage } from './api'
import { useRealtime, type MessageEvent } from './useRealtime'

export interface Message {
  id: string
  channelId: string
  authorId: string
  content: string
  createdAt: string
  editedAt: string | null
}

export const PAGE_SIZE = 50

// Message ids are UUIDv7: comparing them as strings sorts them by creation time
const byId = (a: Message, b: Message) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// Merges a page from the API into the messages already shown, oldest first.
// `latest` marks the newest page: a shown message inside its time range that the page
// no longer contains was deleted by its author, so it is removed.
export function mergeMessages(current: Message[], page: Message[], latest = false): Message[] {
  const merged = new Map(current.map((message) => [message.id, message]))
  if (latest) {
    // A partial page is the whole channel: its range starts at the very beginning
    const from = page.length < PAGE_SIZE ? '' : page.map((m) => m.id).sort()[0]!
    const kept = new Set(page.map((m) => m.id))
    for (const id of merged.keys()) if (id >= from && !kept.has(id)) merged.delete(id)
  }
  for (const message of page) merged.set(message.id, message)
  return [...merged.values()].sort(byId)
}

// Applique un changement reçu en direct (ou fait par l'utilisateur ici) aux messages affichés.
export function applyEvent(current: Message[], event: MessageEvent): Message[] {
  if (event.type === 'message.deleted') return current.filter((m) => m.id !== event.message.id)
  // La modification d'un message plus ancien que ceux affichés est ignorée : l'ajouter laisserait
  // un trou dans la liste. Il arrivera à jour avec la page précédente.
  if (event.type === 'message.updated' && !current.some((m) => m.id === event.message.id)) {
    return current
  }
  return mergeMessages(current, [event.message])
}

export function useMessages(channelId: Ref<string>) {
  const realtime = useRealtime()
  const messages = ref<Message[]>([])
  const error = ref('')
  const loading = ref(false)
  const hasOlder = ref(false)
  // La connexion temps réel est coupée : les nouveaux messages n'arrivent plus pour l'instant.
  const reconnecting = computed(() => realtime.status.value === 'reconnecting')

  // Changements reçus pendant le chargement de la dernière page. La page a pu être lue avant eux :
  // ils sont appliqués tout de suite, puis appliqués à nouveau par-dessus la page quand elle arrive.
  // Sinon, un message arrivé pendant le chargement disparaîtrait de l'écran.
  let loadsInFlight = 0
  let replay: MessageEvent[] = []

  const url = (id: string, path = '') => `${messagingUrl}/channels/${id}/messages${path}`
  const fetchPage = (id: string, before?: string) => {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) })
    if (before) query.set('before', before)
    return apiRequest<Message[]>(url(id, `?${query}`))
  }

  // Seulement pour le channel ouvert : l'utilisateur a pu en changer entre-temps.
  function change(event: MessageEvent) {
    if (event.message.channelId !== channelId.value) return
    messages.value = applyEvent(messages.value, event)
    if (loadsInFlight > 0) replay.push(event)
  }

  // Charge la dernière page et la fusionne : ajoute ce qui manquait, retire ce qui a été supprimé.
  // `opening` : le channel vient d'être ouvert (liste vide, « Chargement… »).
  async function loadLatest(id: string, opening = false) {
    loadsInFlight++
    if (opening) loading.value = true
    try {
      const page = await fetchPage(id)
      if (id !== channelId.value) return
      const wasEmpty = messages.value.length === 0
      messages.value = replay.reduce(applyEvent, mergeMessages(messages.value, page, true))
      if (wasEmpty) hasOlder.value = page.length === PAGE_SIZE
      error.value = ''
    } catch (e) {
      if (id === channelId.value) error.value = errorMessage(e)
    } finally {
      loadsInFlight--
      if (loadsInFlight === 0) replay = []
      // Après un changement de channel, `loading` appartient au nouveau channel
      if (opening && id === channelId.value) loading.value = false
    }
  }

  async function loadOlder() {
    const id = channelId.value
    const oldest = messages.value[0]
    if (!id || !oldest || loading.value) return
    loading.value = true
    try {
      const page = await fetchPage(id, oldest.id)
      if (id !== channelId.value) return
      messages.value = mergeMessages(messages.value, page)
      hasOlder.value = page.length === PAGE_SIZE
    } catch (e) {
      error.value = errorMessage(e)
    } finally {
      if (id === channelId.value) loading.value = false
    }
  }

  // send, edit and remove throw on failure: the component that called them shows the error
  async function send(content: string) {
    const message = await apiRequest<Message>(url(channelId.value), {
      method: 'POST',
      body: JSON.stringify({ content }),
    })
    change({ type: 'message.created', message })
  }

  async function edit(message: Message, content: string) {
    const updated = await apiRequest<Message>(url(message.channelId, `/${message.id}`), {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    })
    change({ type: 'message.updated', message: updated })
  }

  async function remove(message: Message) {
    await apiRequest<null>(url(message.channelId, `/${message.id}`), { method: 'DELETE' })
    change({ type: 'message.deleted', message: { id: message.id, channelId: message.channelId } })
  }

  let unsubscribe = () => {}

  function open(id: string) {
    unsubscribe()
    unsubscribe = () => {}
    messages.value = []
    hasOlder.value = false
    error.value = ''
    loading.value = false
    replay = []
    if (!id) return
    // Tout de suite par REST : le channel s'affiche même si le temps réel est indisponible.
    void loadLatest(id, true)
    // Puis à chaque abonnement actif (à l'ouverture et après chaque reconnexion) : la dernière
    // page est rechargée pour rattraper ce qui a pu être manqué, et la suite arrive en direct.
    unsubscribe = realtime.subscribe(id, {
      onSubscribed: () => void loadLatest(id),
      onEvent: change,
    })
  }

  watch(channelId, open, { immediate: true })
  onScopeDispose(() => unsubscribe())

  return { messages, error, loading, hasOlder, reconnecting, loadOlder, send, edit, remove }
}
