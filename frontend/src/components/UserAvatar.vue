<script setup lang="ts">
defineProps<{
  username: string
  avatarUrl: string | null
  size?: string
}>()
</script>

<template>
  <img v-if="avatarUrl" :src="avatarUrl" :alt="`Avatar de ${username}`" :style="{ width: size, height: size }" />
  <span v-else :style="{ width: size, height: size }" aria-hidden="true">
    {{ username.slice(0, 1).toUpperCase() }}
  </span>
</template>

<style scoped>
img,
span {
  flex: none;
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  object-fit: cover;
}

span {
  display: grid;
  place-items: center;
  background: var(--color-avatar);
  color: var(--color-heading);
  font-weight: bold;
}
</style>
