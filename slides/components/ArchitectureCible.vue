<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const boites: Boite[] = [
  { x: 0, y: 170, l: 140, h: 66, titre: 'Navigateurs' },
  { x: 200, y: 170, l: 160, h: 66, titre: 'Load balancer', sous: 'TLS' },
  { x: 420, y: 170, l: 140, h: 66, titre: 'Gateways', sous: 'nginx × N' },
  { x: 620, y: 20, l: 230, h: 84, titre: 'Les autres × N', sous: 'auth, community, social' },
  { x: 620, y: 170, l: 230, h: 66, titre: 'messaging × N' },
  { x: 620, y: 312, l: 230, h: 66, titre: 'realtime × N' },
  { x: 936, y: 20, l: 200, h: 84, titre: 'PostgreSQL', sous: 'primaire + réplicas', base: true, ton: 'fort' },
  { x: 936, y: 166, l: 200, h: 74, titre: 'ScyllaDB', sous: 'messages par salon', base: true, ton: 'fort' },
  { x: 936, y: 312, l: 200, h: 66, titre: 'Redis', sous: 'pub/sub, présence', ton: 'fort' },
]
const liens: Lien[] = [
  { d: 'M140 203 H200' },
  { d: 'M360 203 H420' },
  { d: 'M560 203 H595 V62 H620' },
  { d: 'M560 203 H620' },
  { d: 'M280 236 V345 H620', texte: 'WebSocket', tx: 460, ty: 334, pointille: true },
  { d: 'M850 62 H936' },
  { d: 'M850 203 H936' },
  { d: 'M800 236 V275 H1036 V312', texte: 'publie', tx: 900, ty: 266 },
  { d: 'M936 345 H850' },
]
</script>

<template>
  <Schema :l="1136" :h="380" titre="Architecture cible, conçue et non développée" :boites="boites" :liens="liens" />
</template>
