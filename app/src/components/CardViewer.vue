<script setup>
import { RARITY } from '../lib/cards.js'
import CardFace from './CardFace.vue'

// Full-screen look at a collected card. `info` is its collection entry ({ count, first }).
defineProps({ card: Object, info: Object })
defineEmits(['close'])
</script>

<template>
  <Teleport to="body">
    <div v-if="card" class="viewer" @click.self="$emit('close')">
      <CardFace :card="card" :count="info?.count" size="full" />
      <p class="who">{{ card.name }}</p>
      <p v-if="card.fact" class="fact">{{ card.fact }}</p>
      <p class="muted sub">
        {{ RARITY[card.rarity].label }} · 已有 {{ info?.count }} 张
        <template v-if="info?.first"> · 第一次 {{ info.first }}</template>
      </p>
      <button class="primary" @click="$emit('close')">关闭</button>
    </div>
  </Teleport>
</template>

<style scoped>
.viewer {
  position: fixed; inset: 0; z-index: 40; padding: 24px;
  background: rgba(40, 30, 20, .62); backdrop-filter: blur(3px);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  animation: fade-in .15s ease-out;
}
.viewer :deep(.card-face) { animation: lift .2s ease-out; }
.who { font-size: 40px; font-weight: 700; color: #fff; margin: 6px 0 0; }
/* One line of 小知识 printed on the art, big enough to read out loud. */
.fact { font-size: 24px; line-height: 1.5; color: #fff; margin: 0; max-width: min(78vw, 520px); text-align: center; }
.sub { color: #efe6d8; margin: 0 0 6px; }
@keyframes fade-in { from { opacity: 0; } }
@keyframes lift { from { opacity: 0; transform: scale(.94); } }
</style>
