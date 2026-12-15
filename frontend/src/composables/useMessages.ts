import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { messagingUrl } from '../stores/session'
import { apiRequest, errorMessage } from './api'

export interface Message {
  id: string
  channelId: string
  authorId: string
  content: string
  createdAt: string
  editedAt: string | null
}

export const PAGE_SIZE = 50
// No real-time service yet: the open channel is refreshed at this interval
const REFRESH_MS = 3000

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

export function useMessages(channelId: Ref<string>) {
  const messages = ref<Message[]>([])
  const error = ref('')
  const loading = ref(false)
  const hasOlder = ref(false)
  // Bumped when a change made by the user is done. A refresh sent before that may describe
  // the channel without the change: its answer is dropped, the next refresh is up to date.
  let changes = 0

  const url = (id: string, path = '') => `${messagingUrl}/channels/${id}/messages${path}`
  const fetchPage = (id: string, before?: string) => {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) })
    if (before) query.set('before', before)
    return apiRequest<Message[]>(url(id, `?${query}`))
  }

  // Only apply an answer if the user is still on the channel it was asked for
  function apply(id: string, page: Message[], latest: boolean) {
    if (id !== channelId.value) return
    messages.value = mergeMessages(messages.value, page, latest)
  }

  async function load(id: string) {
    messages.value = []
    hasOlder.value = false
    error.value = ''
    loading.value = !!id
    if (!id) return
    try {
      const page = await fetchPage(id)
      apply(id, page, true)
      if (id === channelId.value) hasOlder.value = page.length === PAGE_SIZE
    } catch (e) {
      if (id === channelId.value) error.value = errorMessage(e)
    } finally {
      // After a channel switch, `loading` belongs to the new channel
      if (id === channelId.value) loading.value = false
    }
  }

  async function loadOlder() {
    const id = channelId.value
    const oldest = messages.value[0]
    if (!id || !oldest || loading.value) return
    loading.value = true
    try {
      const page = await fetchPage(id, oldest.id)
      apply(id, page, false)
      if (id === channelId.value) hasOlder.value = page.length === PAGE_SIZE
    } catch (e) {
      error.value = errorMessage(e)
    } finally {
      if (id === channelId.value) loading.value = false
    }
  }

  async function refresh() {
    const id = channelId.value
    if (!id || loading.value || document.hidden) return
    const before = changes
    try {
      const page = await fetchPage(id)
      if (before === changes) apply(id, page, true)
      if (id === channelId.value) error.value = ''
    } catch (e) {
      if (id === channelId.value) error.value = errorMessage(e)
    }
  }

  // send, edit and remove throw on failure: the component that called them shows the error
  async function send(content: string) {
    const id = channelId.value
    const message = await apiRequest<Message>(url(id), {
      method: 'POST',
      body: JSON.stringify({ content }),
    })
    changes++
    apply(id, [message], false)
  }

  async function edit(message: Message, content: string) {
    const updated = await apiRequest<Message>(url(message.channelId, `/${message.id}`), {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    })
    changes++
    apply(message.channelId, [updated], false)
  }

  async function remove(message: Message) {
    await apiRequest<null>(url(message.channelId, `/${message.id}`), { method: 'DELETE' })
    changes++
    messages.value = messages.value.filter((m) => m.id !== message.id)
  }

  watch(channelId, load, { immediate: true })
  const timer = setInterval(refresh, REFRESH_MS)
  onScopeDispose(() => clearInterval(timer))

  return { messages, error, loading, hasOlder, loadOlder, send, edit, remove }
}
