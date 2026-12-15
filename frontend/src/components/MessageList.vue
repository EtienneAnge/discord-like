<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { Message } from '../composables/useMessages'
import MessageItem from './MessageItem.vue'

type Author = { username: string; avatarUrl: string | null }

const props = defineProps<{
  messages: Message[]
  authors: Map<string, Author>
  currentUserId: string
  hasOlder: boolean
  loading: boolean
  edit: (message: Message, content: string) => Promise<unknown>
  remove: (message: Message) => Promise<unknown>
}>()

const emit = defineEmits<{ loadOlder: [] }>()

// A member who left the community no longer has a profile in the member list
const formerMember: Author = { username: 'Ancien membre', avatarUrl: null }

const list = ref<HTMLElement>()

// Keeps the view where the user expects it when messages change:
// at the bottom if they were reading the latest ones, on the same message if older ones were added above.
watch(
  () => props.messages,
  async (now, before) => {
    const el = list.value
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    const olderAdded = before.length > 0 && now[0]?.id !== before[0]?.id
    const heightBefore = el.scrollHeight
    await nextTick()
    if (olderAdded && !atBottom) el.scrollTop += el.scrollHeight - heightBefore
    else if (atBottom || before.length === 0) el.scrollTop = el.scrollHeight
  },
)
</script>

<template>
  <div ref="list" class="list" role="log" aria-label="Messages">
    <button
      v-if="hasOlder"
      type="button"
      class="older"
      :disabled="loading"
      @click="emit('loadOlder')"
    >
      {{ loading ? 'Chargement…' : 'Charger les messages précédents' }}
    </button>
    <p v-if="loading && !messages.length" class="empty" role="status">Chargement…</p>
    <p v-else-if="!messages.length" class="empty">Aucun message. Lance la conversation !</p>
    <MessageItem
      v-for="message in messages"
      :key="message.id"
      :message="message"
      :author="authors.get(message.authorId) ?? formerMember"
      :mine="message.authorId === currentUserId"
      :edit="edit"
      :remove="remove"
    />
  </div>
</template>

<style scoped>
.list {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-height: 0;
  overflow-y: auto;
}

/* Few messages: they sit at the bottom, next to the text field */
.list > :first-child {
  margin-top: auto;
}

.older {
  align-self: center;
  padding: 0.25rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.empty {
  text-align: center;
  opacity: 0.7;
}
</style>
