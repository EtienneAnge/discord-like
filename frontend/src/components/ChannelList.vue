<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { errorMessage, type Channel, type Community } from '../composables/useCommunities'
import EditableTitle from './EditableTitle.vue'

const props = defineProps<{
  community: Community
  channels: Channel[]
  channelsLoading: boolean
  selectedId: string
  isOwner: boolean
  create: (name: string) => Promise<unknown>
  leave: () => Promise<unknown>
  rename: (name: string) => Promise<unknown>
  remove: () => Promise<unknown>
}>()

const labels = computed(() => ({
  rename: 'Renommer la communauté',
  input: 'Nouveau nom de la communauté',
  remove: 'Supprimer la communauté',
  confirm: `Supprimer la communauté ${props.community.name}, ses salons et tous leurs messages ?`,
}))

const adding = ref(false)
const name = ref('')
const message = ref('')
const loading = ref(false)

async function submit() {
  loading.value = true
  message.value = ''
  try {
    await props.create(name.value.trim())
    name.value = ''
    adding.value = false
  } catch (error) {
    message.value = errorMessage(error)
  } finally {
    loading.value = false
  }
}

async function confirmLeave() {
  if (!confirm(`Quitter la communauté ${props.community.name} ?`)) return
  message.value = ''
  try {
    await props.leave()
  } catch (error) {
    message.value = errorMessage(error)
  }
}

async function copyInvite() {
  try {
    await navigator.clipboard.writeText(props.community.inviteCode)
    message.value = 'Code copié.'
  } catch {
    message.value = 'Copie impossible.'
  }
}
</script>

<template>
  <nav aria-labelledby="community-name">
    <div class="title">
      <EditableTitle
        class="name"
        heading-id="community-name"
        :name="community.name"
        :level="2"
        :editable="isOwner"
        :rename="rename"
        :remove="remove"
        :labels="labels"
      />
      <!-- The owner cannot leave: they delete the community instead -->
      <button v-if="!isOwner" type="button" class="leave" @click="confirmLeave">Quitter</button>
    </div>

    <p class="invite">
      Invitation : <code>{{ community.inviteCode }}</code>
      <button type="button" @click="copyInvite">Copier</button>
    </p>

    <div class="title">
      <h3>Salons</h3>
      <button
        v-if="isOwner"
        type="button"
        :aria-expanded="adding"
        aria-controls="new-channel"
        title="Créer un salon"
        aria-label="Créer un salon"
        @click="adding = !adding"
      >
        +
      </button>
    </div>

    <form v-if="adding" id="new-channel" @submit.prevent="submit">
      <input
        v-model="name"
        aria-label="Nom du salon"
        placeholder="nouveau-salon"
        required
        maxlength="100"
        autocomplete="off"
      />
      <button :disabled="loading || !name.trim()">Créer</button>
    </form>

    <p class="message" role="status">{{ message }}</p>

    <ul>
      <li v-for="channel in channels" :key="channel.id">
        <RouterLink
          :to="{ name: 'chat', params: { communityId: community.id, channelId: channel.id } }"
          :aria-current="channel.id === selectedId ? 'page' : undefined"
        >
          # {{ channel.name }}
        </RouterLink>
      </li>
    </ul>
    <p v-if="channelsLoading" class="empty" role="status">Chargement…</p>
    <p v-else-if="!channels.length" class="empty">Aucun salon.</p>
  </nav>
</template>

<style scoped>
nav {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
  padding: 1rem 0.75rem;
  border-right: 1px solid var(--color-border);
  overflow-y: auto;
}

h3 {
  font-size: 0.8rem;
  text-transform: uppercase;
  opacity: 0.7;
}

.invite {
  font-size: 0.85rem;
}

.title,
form {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem;
}

input {
  flex: 1;
  min-width: 0;
  padding: 0.25rem 0.5rem;
  font: inherit;
}

button {
  padding: 0.1rem 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

button:hover {
  background: var(--color-background-mute);
}

.name {
  flex: 1;
}

.leave {
  flex: none;
  font-size: 0.8rem;
}

.message:empty {
  display: none;
}

.message,
.empty {
  font-size: 0.85rem;
  opacity: 0.8;
}

ul {
  padding: 0;
  list-style: none;
}

a {
  display: block;
  padding: 0.3rem 0.5rem;
  border-radius: 4px;
  color: inherit;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

a:hover,
a[aria-current='page'] {
  background: var(--color-background-mute);
}

a[aria-current='page'] {
  font-weight: bold;
}
</style>
