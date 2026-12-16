<script setup lang="ts">
import { onSlideEnter, onSlideLeave, useSlideContext } from '@slidev/client'
import confetti from 'canvas-confetti'

// Seulement sur la slide projetée : pas dans les aperçus ni la fenêtre du présentateur
const { $renderContext } = useSlideContext()
const colors = ['#5a35e8', '#c4214d', '#0a7a50', '#ffc53d', '#ffffff']

onSlideEnter(() => {
  if ($renderContext.value !== 'slide') return
  confetti({ particleCount: 200, spread: 120, startVelocity: 55, origin: { x: 0.5, y: 0.65 }, colors })
})
onSlideLeave(() => confetti.reset())
</script>

<template><span hidden /></template>
