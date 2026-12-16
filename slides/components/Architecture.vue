<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const y = (rang: number) => rang * 94
const services = [
  ['auth', 'comptes, JWT, profils'],
  ['social', 'amis, statuts'],
  ['messaging', 'messages, historique'],
  ['community', 'communautés, salons'],
  ['realtime', 'connexions WebSocket'],
] as const

const boites: Boite[] = [
  { x: 0, y: 192, l: 150, h: 64, titre: 'Navigateur', sous: 'Vue 3' },
  { x: 250, y: 192, l: 150, h: 64, titre: 'Gateway', sous: 'nginx', ton: 'fort' },
  ...services.map(([titre, sous], i) => ({ x: 520, y: y(i), l: 260, h: 64, titre, sous })),
  ...services.slice(0, 4).map(([titre], i) => ({ x: 960, y: y(i), l: 176, h: 64, titre, base: true })),
  { x: 960, y: y(4), l: 176, h: 64, titre: 'Redis', sous: 'pub/sub' },
]
const liens: Lien[] = [
  { d: 'M150 224 H250' },
  ...services.map((_, i) => ({ d: `M400 224 H460 V${y(i) + 32} H520` })),
  ...services.slice(0, 4).map((_, i) => ({ d: `M780 ${y(i) + 32} H960` })),
  { d: `M650 ${y(2) + 64} V${y(3)}`, texte: 'membre du salon ?', tx: 664, ty: y(3) - 10, ancre: 'start', pointille: true },
  { d: `M650 ${y(4)} V${y(3) + 64}`, texte: 'membre du salon ?', tx: 664, ty: y(4) - 10, ancre: 'start', pointille: true },
  { d: `M780 ${y(2) + 50} H870 V${y(4) + 20} H960`, texte: 'publie', tx: 884, ty: y(3) + 78, ancre: 'start', ton: 'fort' },
  { d: `M960 ${y(4) + 46} H780`, texte: 'événements', tx: 864, ty: y(4) + 70, ton: 'fort' },
]
</script>

<template>
  <Schema :l="1136" :h="446" titre="Architecture livrée" :boites="boites" :liens="liens" />
</template>
