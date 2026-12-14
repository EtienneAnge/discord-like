<script setup lang="ts">
import { ref, useId } from 'vue'
import { errorMessage } from '../composables/api'

// Text field for a message: writing a new one, or editing one in place (`initial` set).
const props = defineProps<{
  label: string
  submitLabel: string
  submit: (content: string) => Promise<unknown>
  initial?: string
  placeholder?: string
}>()

const emit = defineEmits<{ cancel: [] }>()

const content = ref(props.initial ?? '')
const busy = ref(false)
const error = ref('')
const errorId = useId()

// Enter submits, Shift+Enter adds a new line
async function onSubmit() {
  const text = content.value.trim()
  if (!text || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await props.submit(text)
    content.value = ''
  } catch (e) {
    // The text stays in the field so the user can try again
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form @submit.prevent="onSubmit">
    <p v-if="error" :id="errorId" role="alert">{{ error }}</p>
    <div class="row">
      <textarea
        v-model="content"
        rows="1"
        maxlength="4000"
        :aria-label="label"
        :aria-describedby="error ? errorId : undefined"
        :placeholder="placeholder"
        @keydown.enter.exact.prevent="onSubmit"
        @keydown.esc="initial !== undefined && emit('cancel')"
      ></textarea>
      <button v-if="initial !== undefined" type="button" @click="emit('cancel')">Annuler</button>
      <button :disabled="busy || !content.trim()">{{ submitLabel }}</button>
    </div>
  </form>
</template>

<style scoped>
form {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.row {
  display: flex;
  gap: 0.5rem;
}

textarea {
  flex: 1;
  min-width: 0;
  max-height: 10rem;
  padding: 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-background-soft);
  color: inherit;
  font: inherit;
  resize: vertical;
  field-sizing: content;
}

button {
  padding: 0 1rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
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
