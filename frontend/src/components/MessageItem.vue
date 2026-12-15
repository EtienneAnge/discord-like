<script setup lang="ts">
import { ref } from 'vue'
import { errorMessage } from '../composables/api'
import type { Message } from '../composables/useMessages'
import UserAvatar from './UserAvatar.vue'
import MessageForm from './MessageForm.vue'

const props = defineProps<{
  message: Message
  author: { username: string; avatarUrl: string | null }
  // Only the author can edit or delete a message (the API checks it too)
  mine: boolean
  edit: (message: Message, content: string) => Promise<unknown>
  remove: (message: Message) => Promise<unknown>
}>()

const editing = ref(false)
const error = ref('')

const time = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

async function save(content: string) {
  if (content !== props.message.content) await props.edit(props.message, content)
  editing.value = false
}

async function confirmRemove() {
  if (!confirm('Supprimer ce message ?')) return
  error.value = ''
  try {
    await props.remove(props.message)
  } catch (e) {
    error.value = errorMessage(e)
  }
}
</script>

<template>
  <article :aria-label="`Message de ${author.username}`">
    <UserAvatar :username="author.username" :avatar-url="author.avatarUrl" />
    <div class="body">
      <header>
        <strong>{{ author.username }}</strong>
        <time :datetime="message.createdAt">{{ time.format(new Date(message.createdAt)) }}</time>
        <span
          v-if="message.editedAt"
          class="edited"
          :title="time.format(new Date(message.editedAt))"
        >
          (modifié)
        </span>
      </header>

      <MessageForm
        v-if="editing"
        label="Modifier le message"
        submit-label="Enregistrer"
        :initial="message.content"
        :submit="save"
        @cancel="editing = false"
      />
      <p v-else class="content">{{ message.content }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>

    <div v-if="mine && !editing" class="actions">
      <button type="button" @click="editing = true">Modifier</button>
      <button type="button" @click="confirmRemove">Supprimer</button>
    </div>
  </article>
</template>

<style scoped>
article {
  position: relative;
  display: flex;
  gap: 0.75rem;
  padding: 0.4rem 0.5rem;
  border-radius: 6px;
}

article:hover,
article:focus-within {
  background: var(--color-background-soft);
}

.body {
  flex: 1;
  min-width: 0;
}

header {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.5rem;
}

time,
.edited {
  font-size: 0.75rem;
  opacity: 0.7;
}

.content {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

[role='alert'] {
  font-size: 0.85rem;
}

/* Shown on hover or keyboard focus, always shown on touch screens */
.actions {
  position: absolute;
  top: 0.2rem;
  right: 0.5rem;
  display: flex;
  gap: 0.25rem;
  opacity: 0;
}

article:hover .actions,
article:focus-within .actions {
  opacity: 1;
}

@media (hover: none) {
  .actions {
    position: static;
    opacity: 1;
  }
}

button {
  padding: 0.1rem 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-background);
  color: inherit;
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}

button:hover {
  background: var(--color-background-mute);
}
</style>
