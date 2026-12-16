<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const boites: Boite[] = [
  { x: 0, y: 0, l: 220, h: 70, titre: 'Token 1', sous: 'déjà utilisé' },
  { x: 458, y: 0, l: 220, h: 70, titre: 'Token 2', sous: 'déjà utilisé' },
  { x: 916, y: 0, l: 220, h: 70, titre: 'Token 3', sous: 'valide', ton: 'fort' },
  { x: 458, y: 128, l: 678, h: 60, titre: 'Toute la famille est révoquée', ton: 'alerte' },
]
const liens: Lien[] = [
  { d: 'M220 35 H458', texte: 'échangé', tx: 336, ty: 24 },
  { d: 'M678 35 H916', texte: 'échangé', tx: 794, ty: 24 },
  { d: 'M110 70 V158 H458', texte: 'présenté à nouveau', tx: 284, ty: 182, ton: 'alerte' },
]
</script>

<template>
  <Schema :l="1136" :h="192" titre="Rotation des refresh tokens et détection de réutilisation" :boites="boites" :liens="liens" />
</template>
