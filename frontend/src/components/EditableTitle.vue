<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { errorMessage } from '../composables/api'

// A title that its owner can rename in place or delete (a channel, a community…)
const props = defineProps<{
  name: string
  level: 1 | 2
  // Only the owner gets the buttons (the API checks it too)
  editable: boolean
  rename: (name: string) => Promise<unknown>
  remove: () => Promise<unknown>
  labels: { rename: string; input: string; remove: string; confirm: string }
  prefix?: string
  headingId?: string
}>()

const renaming = ref(false)
const draft = ref('')
const busy = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()

async function startRename() {
  draft.value = props.name
  error.value = ''
  renaming.value = true
  await nextTick()
  input.value?.select()
}

// Runs an action, keeps the title usable and shows why it failed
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

async function save() {
  const name = draft.value.trim()
  if (name === props.name || (await attempt(() => props.rename(name)))) renaming.value = false
}

async function confirmRemove() {
  if (confirm(props.labels.confirm)) await attempt(props.remove)
}
</script>

<template>
  <div class="editable-title">
    <div class="row">
      <form v-if="renaming" @submit.prevent="save" @keydown.esc="renaming = false">
        <input
          ref="input"
          v-model="draft"
          :aria-label="labels.input"
          required
          maxlength="100"
          autocomplete="off"
        />
        <div class="buttons">
          <button type="button" @click="renaming = false">Annuler</button>
          <button :disabled="busy || !draft.trim()">Enregistrer</button>
        </div>
      </form>
      <component :is="`h${level}`" v-else :id="headingId">{{ prefix }}{{ name }}</component>

      <div v-if="editable && !renaming" class="buttons">
        <button
          type="button"
          class="icon"
          :disabled="busy"
          :title="labels.rename"
          :aria-label="labels.rename"
          @click="startRename"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16z" />
          </svg>
        </button>
        <button
          type="button"
          class="icon"
          :disabled="busy"
          :title="labels.remove"
          :aria-label="labels.remove"
          @click="confirmRemove"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
        </button>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.editable-title {
  min-width: 0;
}

.row,
form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem;
}

form {
  flex: 1;
  min-width: 0;
}

h1,
h2 {
  flex: 1;
  min-width: 0;
  font-weight: bold;
  overflow-wrap: anywhere;
}

h1 {
  font-size: 1.2rem;
}

h2 {
  font-size: 1.1rem;
}

/* Wraps under the field when there is no room beside it (narrow channel column) */
input {
  flex: 1 1 8rem;
  min-width: 0;
  padding: 0.25rem 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-background-soft);
  color: inherit;
  font: inherit;
}

.buttons {
  display: flex;
  gap: 0.25rem;
}

button {
  padding: 0.2rem 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

button.icon {
  display: grid;
  place-items: center;
  padding: 0.25rem;
}

svg {
  width: 1rem;
  height: 1rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

button:hover:not(:disabled) {
  background: var(--color-background-mute);
}

button:disabled {
  cursor: default;
  opacity: 0.5;
}

[role='alert'] {
  font-size: 0.85rem;
}
</style>
