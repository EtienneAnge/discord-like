<script setup lang="ts">
import { ref } from 'vue'
import { errorMessage, type Community } from '../composables/useCommunities'

const props = defineProps<{
  create: (name: string) => Promise<Community>
  join: (inviteCode: string) => Promise<Community>
}>()

const emit = defineEmits<{ done: [community: Community] }>()

// Native <dialog>: focus trap, Escape to close and backdrop come for free
const dialog = ref<HTMLDialogElement>()
const name = ref('')
const inviteCode = ref('')
const message = ref('')
const loading = ref(false)

function open() {
  name.value = ''
  inviteCode.value = ''
  message.value = ''
  dialog.value?.showModal()
}

async function run(action: () => Promise<Community>) {
  loading.value = true
  message.value = ''
  try {
    const community = await action()
    dialog.value?.close()
    emit('done', community)
  } catch (error) {
    message.value = errorMessage(error)
  } finally {
    loading.value = false
  }
}

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" aria-labelledby="community-dialog-title">
    <h2 id="community-dialog-title">Ajouter une communauté</h2>

    <form @submit.prevent="run(() => props.create(name.trim()))">
      <label>
        Créer une communauté
        <input v-model="name" placeholder="Nom" required maxlength="100" autocomplete="off" />
      </label>
      <button :disabled="loading || !name.trim()">Créer</button>
    </form>

    <form @submit.prevent="run(() => props.join(inviteCode.trim()))">
      <label>
        Rejoindre avec un code d'invitation
        <input
          v-model="inviteCode"
          placeholder="a1b2c3d4"
          required
          maxlength="64"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <button :disabled="loading || !inviteCode.trim()">Rejoindre</button>
    </form>

    <p role="alert">{{ message }}</p>

    <button type="button" class="close" @click="dialog?.close()">Fermer</button>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(24rem, calc(100% - 2rem));
  margin: auto;
  padding: 1.5rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-background);
  color: var(--color-text);
}

dialog[open] {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

dialog::backdrop {
  background: rgb(0 0 0 / 0.5);
}

h2 {
  font-size: 1.2rem;
  font-weight: bold;
}

form,
label {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

input,
button {
  padding: 0.5rem;
  font: inherit;
}

p:empty {
  display: none;
}

.close {
  align-self: flex-end;
}
</style>
