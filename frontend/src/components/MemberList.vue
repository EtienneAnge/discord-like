<script setup lang="ts">
import { computed, ref } from 'vue'
import { sendFriendRequest } from '../composables/useFriends'
import { errorMessage } from '../composables/api'
import type { Member } from '../composables/useMembers'
import { STATUS_LABELS } from '../composables/useStatus'
import { useSessionStore } from '../stores/session'
import UserAvatar from './UserAvatar.vue'

const props = defineProps<{ members: Member[]; loading: boolean }>()

const session = useSessionStore()
const message = ref('')

const groups = computed(() => [
  { title: 'En ligne', list: props.members.filter((member) => member.status !== 'OFFLINE') },
  { title: 'Hors ligne', list: props.members.filter((member) => member.status === 'OFFLINE') },
])

async function addFriend(member: Member) {
  message.value = ''
  try {
    await sendFriendRequest(member.id)
    message.value = `Demande envoyée à ${member.username}.`
  } catch (error) {
    message.value = errorMessage(error)
  }
}
</script>

<template>
  <aside aria-label="Membres">
    <p role="status">{{ message }}</p>
    <p v-if="loading" role="status">Chargement…</p>
    <template v-for="group in loading ? [] : groups" :key="group.title">
      <h2>{{ group.title }} ({{ group.list.length }})</h2>
      <ul>
        <li v-for="member in group.list" :key="member.id">
          <span class="avatar">
            <UserAvatar :username="member.username" :avatar-url="member.avatarUrl" />
            <span class="dot" :class="member.status.toLowerCase()"></span>
          </span>
          <span class="name">
            {{ member.username }}
            <!-- The group title already says "online" or "offline" -->
            <small v-if="member.status === 'IDLE' || member.status === 'DND'">
              {{ STATUS_LABELS[member.status] }}
            </small>
          </span>
          <button
            v-if="member.id !== session.userId"
            type="button"
            title="Ajouter en ami"
            :aria-label="`Ajouter ${member.username} en ami`"
            @click="addFriend(member)"
          >
            +
          </button>
        </li>
      </ul>
    </template>
  </aside>
</template>

<style scoped>
aside {
  padding: 1rem;
  border-left: 1px solid var(--color-border);
  overflow-y: auto;
}

@media (max-width: 600px) {
  aside {
    display: none;
  }
}

h2 {
  font-size: 1rem;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0;
}

.name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

button {
  padding: 0 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.avatar {
  position: relative;
  display: flex;
}

.dot {
  position: absolute;
  right: -0.1rem;
  bottom: -0.1rem;
  width: 0.7rem;
  height: 0.7rem;
  border: 2px solid var(--color-background);
  border-radius: 50%;
  background: var(--color-offline);
}

.dot.online {
  background: var(--color-online);
}

.dot.idle {
  background: var(--color-idle);
}

.dot.dnd {
  background: var(--color-dnd);
}

small {
  display: block;
  opacity: 0.8;
}
</style>
