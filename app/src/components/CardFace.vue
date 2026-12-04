<script setup>
import { ref } from 'vue'
import { RARITY } from '../lib/cards.js'

// card: an entry of the card resource pack. `back` draws it as a silhouette.
const props = defineProps({
  card: Object,
  back: Boolean,
  count: Number,
  size: { type: String, default: 'normal' }, // 'normal' | 'big' | 'full'
})
const artFailed = ref(false)
</script>

<template>
  <div class="card-face" :class="[card.rarity, size, { back }]">
    <div class="rarity">{{ RARITY[card.rarity].label }} {{ RARITY[card.rarity].emoji }}</div>
    <div class="art">
      <img v-if="!back && !artFailed" :src="`./${card.img}`" :alt="card.name" @error="artFailed = true" />
      <span v-else class="glyph">❓</span>
      <span v-if="count > 1 && !back" class="count">×{{ count }}</span>
    </div>
    <div class="name">{{ back ? '？？？' : card.name }}</div>
    <div class="title">{{ back ? '还没抽到' : '★'.repeat(RARITY[card.rarity].stars) }}</div>
  </div>
</template>

<style scoped>
.card-face {
  --frame: #b9b2a7;
  --glow: rgba(0, 0, 0, .08);
  width: 168px;
  padding: 12px;
  border-radius: 18px;
  background: var(--card);
  border: 5px solid var(--frame);
  box-shadow: 0 4px 14px var(--glow);
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 4px;
  box-sizing: border-box;
}
.card-face.rare { --frame: #4f8ede; --glow: rgba(79, 142, 222, .35); background: linear-gradient(180deg, #f4f8ff, var(--card)); }
.card-face.legendary { --frame: #e0a02a; --glow: rgba(224, 160, 42, .45); background: linear-gradient(180deg, #fff8e6, var(--card)); }
.card-face.big { width: 300px; padding: 20px; gap: 8px; border-width: 7px; }
.card-face.full { width: min(78vw, 500px); padding: 24px; gap: 10px; border-width: 8px; }
.card-face.clickable { cursor: zoom-in; transition: transform .12s; }
.card-face.clickable:active { transform: scale(.97); }
.card-face.back { filter: grayscale(1); opacity: .6; }
.rarity { font-size: 14px; color: var(--muted); text-align: right; }
.art { position: relative; aspect-ratio: 1; border-radius: 12px; background: var(--accent-soft); display: grid; place-items: center; overflow: hidden; }
.art img { width: 100%; height: 100%; object-fit: cover; }
.glyph { font-size: 64px; }
.big .glyph { font-size: 110px; }
.full .glyph { font-size: 170px; }
.full .rarity { font-size: 20px; }
.full .name { font-size: 42px; }
.full .title { font-size: 28px; letter-spacing: 4px; }
.full .count { font-size: 20px; }
.count { position: absolute; right: 6px; bottom: 6px; background: rgba(0, 0, 0, .55); color: #fff; border-radius: 10px; padding: 2px 8px; font-size: 15px; }
.name { font-size: 22px; font-weight: 700; }
.big .name { font-size: 30px; }
.title { font-size: 15px; color: var(--accent); }
.big .title { font-size: 18px; }
.treasure { font-size: 13px; color: var(--muted); }
.big .treasure { font-size: 16px; }
</style>
