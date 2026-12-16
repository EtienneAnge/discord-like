<script setup lang="ts">
import { onSlideEnter, onSlideLeave, useSlideContext } from '@slidev/client'
import confetti from 'canvas-confetti'

// Seulement sur la slide projetée : pas dans les aperçus ni la fenêtre du présentateur
const { $renderContext } = useSlideContext()
const colors = ['#5a35e8', '#c4214d', '#0a7a50', '#ffc53d', '#ffffff']
let minuteurs: ReturnType<typeof setTimeout>[] = []

function explosion() {
  confetti({ particleCount: 180, spread: 110, startVelocity: 55, origin: { x: 0.5, y: 0.65 }, colors })
  // Puis quelques tirs depuis les deux bords
  minuteurs = [400, 900, 1400, 1900].map((delai) =>
    setTimeout(() => {
      confetti({ particleCount: 70, angle: 60, spread: 65, startVelocity: 60, origin: { x: 0, y: 0.8 }, colors })
      confetti({ particleCount: 70, angle: 120, spread: 65, startVelocity: 60, origin: { x: 1, y: 0.8 }, colors })
    }, delai),
  )
}

onSlideEnter(() => {
  if ($renderContext.value === 'slide') explosion()
})
onSlideLeave(() => {
  minuteurs.forEach(clearTimeout)
  confetti.reset()
})
</script>

<template><span hidden /></template>
