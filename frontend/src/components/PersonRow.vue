<script setup lang="ts">
import UserAvatar from './UserAvatar.vue'

defineProps<{
  username: string
  avatarUrl: string | null
  detail?: string
}>()
</script>

<template>
  <li>
    <UserAvatar :username="username" :avatar-url="avatarUrl" />
    <span class="name">
      {{ username }}
      <small v-if="detail">{{ detail }}</small>
    </span>
    <slot />
  </li>
</template>

<style scoped>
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

small {
  display: block;
  opacity: 0.7;
}
</style>
