<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { errorMessage, type Channel } from '../composables/useCommunities'

const props = defineProps<{
  channel: Channel
  // Only the community owner can rename or delete a channel (the API checks it too)
  isOwner: boolean
  rename: (name: string) => Promise<unknown>
  remove: () => Promise<unknown>
}>()

const renaming = ref(false)
const name = ref('')
const busy = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()

async function startRename() {
  name.value = props.channel.name
  error.value = ''
  renaming.value = true
  await nextTick()
  input.value?.select()
}

// Runs an action, keeps the header usable and shows why it failed
async function attempt(action: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await action()
    return true
  } catch (e) {
    error.value = errorMessage(e)
    return false
  } finally {
    busy.value = false
  }
}

async function saveName() {
  const trimmed = name.value.trim()
  if (trimmed === props.channel.name || (await attempt(() => props.rename(trimmed)))) {
    renaming.value = false
  }
}

async function confirmRemove() {
  const question = `Supprimer le salon # ${props.channel.name} et tous ses messages ?`
  if (confirm(question)) await attempt(props.remove)
}
</script>

<template>
  <header>
    <RouterLink
      class="back"
      :to="{ name: 'chat', params: { communityId: channel.communityId } }"
      aria-label="Retour aux salons"
    >
      ←
    </RouterLink>

    <form v-if="renaming" @submit.prevent="saveName" @keydown.esc="renaming = false">
      <input
        ref="input"
        v-model="name"
        aria-label="Nouveau nom du salon"
        required
        maxlength="100"
        autocomplete="off"
      />
      <button type="button" @click="renaming = false">Annuler</button>
      <button :disabled="busy || !name.trim()">Enregistrer</button>
    </form>
    <h1 v-else># {{ channel.name }}</h1>

    <div v-if="isOwner && !renaming" class="actions">
      <button type="button" :disabled="busy" @click="startRename">Renommer</button>
      <button type="button" :disabled="busy" @click="confirmRemove">Supprimer</button>
    </div>
  </header>
  <p v-if="error" role="alert">{{ error }}</p>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--color-border);
}

h1 {
  flex: 1;
  min-width: 0;
  font-size: 1.2rem;
  font-weight: bold;
  overflow-wrap: anywhere;
}

form {
  flex: 1;
  display: flex;
  gap: 0.25rem;
  min-width: 0;
}

input {
  flex: 1;
  min-width: 0;
  padding: 0.25rem 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-background-soft);
  color: inherit;
  font: inherit;
}

.actions {
  display: flex;
  gap: 0.25rem;
}

button {
  padding: 0.2rem 0.6rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

button:hover:not(:disabled) {
  background: var(--color-background-mute);
}

button:disabled {
  cursor: default;
  opacity: 0.5;
}

.back {
  display: none;
  padding: 0 0.5rem;
  color: inherit;
  font-size: 1.3rem;
  text-decoration: none;
}

[role='alert'] {
  font-size: 0.85rem;
}

/* Phone: the channel list is hidden, the arrow leads back to it */
@media (max-width: 600px) {
  .back {
    display: block;
  }
}
</style>
