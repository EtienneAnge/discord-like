<script setup lang="ts">
import { computed } from 'vue'
import Avatar from './Avatar.vue'

const props = defineProps<{
  members: { id: string; username: string; avatarUrl: string | null; online: boolean }[]
}>()

const online = computed(() => props.members.filter((member) => member.online))
const offline = computed(() => props.members.filter((member) => !member.online))
</script>

<template>
  <aside aria-label="Membres">
    <h2>En ligne ({{ online.length }})</h2>
    <ul>
      <li v-for="member in online" :key="member.id">
        <span class="avatar">
          <Avatar :username="member.username" :avatar-url="member.avatarUrl" />
          <span class="dot on"></span>
        </span>
        {{ member.username }}
      </li>
    </ul>

    <h2>Hors ligne ({{ offline.length }})</h2>
    <ul>
      <li v-for="member in offline" :key="member.id">
        <span class="avatar">
          <Avatar :username="member.username" :avatar-url="member.avatarUrl" />
          <span class="dot"></span>
        </span>
        {{ member.username }}
      </li>
    </ul>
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

.dot.on {
  background: var(--color-online);
}
</style>
