<script setup lang="ts">
import { ref, watch } from 'vue'
import { style } from './styles/style'

// Affiche le nom du style pendant une seconde et demie après la touche S
const visible = ref(false)
let minuteur: ReturnType<typeof setTimeout>
watch(style, () => {
  visible.value = true
  clearTimeout(minuteur)
  minuteur = setTimeout(() => (visible.value = false), 1500)
})
</script>

<template>
  <div v-if="visible" class="nom-style">Style : {{ style }}</div>
</template>
