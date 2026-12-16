<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const boites: Boite[] = [
  { x: 0, y: 148, l: 180, h: 70, titre: 'Ana', sous: 'écrit dans le salon' },
  { x: 420, y: 148, l: 210, h: 70, titre: 'messaging', ton: 'fort' },
  { x: 420, y: 0, l: 210, h: 70, titre: 'community' },
  { x: 926, y: 148, l: 210, h: 70, titre: 'PostgreSQL', base: true },
  { x: 420, y: 296, l: 210, h: 70, titre: 'Redis', sous: 'pub/sub' },
  { x: 690, y: 296, l: 140, h: 70, titre: 'realtime' },
  { x: 966, y: 296, l: 170, h: 70, titre: 'Tom', sous: 'salon ouvert' },
]
const liens: Lien[] = [
  { d: 'M180 170 H420', texte: '1. POST, avec le JWT', tx: 300, ty: 158 },
  { d: 'M525 148 V70', texte: '2. Ana est membre ?', tx: 540, ty: 115, ancre: 'start', pointille: true },
  { d: 'M630 183 H926', texte: '3. INSERT', tx: 778, ty: 171, ton: 'fort' },
  { d: 'M420 198 H180', texte: '201, sans attendre Redis', tx: 300, ty: 222 },
  { d: 'M525 218 V296', texte: '4. PUBLISH channel:42', tx: 540, ty: 264, ancre: 'start', ton: 'fort' },
  { d: 'M630 331 H690', texte: '5.', tx: 658, ty: 319 },
  { d: 'M830 331 H966', texte: '6. WebSocket', tx: 898, ty: 319 },
]
</script>

<template>
  <Schema :l="1136" :h="368" titre="Trajet d’un message, de son envoi à son affichage" :boites="boites" :liens="liens" />
</template>
