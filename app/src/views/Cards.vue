<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { DECK, RARITY } from '../lib/cards.js'
import CardFace from '../components/CardFace.vue'

const store = useAppStore()
const router = useRouter()
const ORDER = ['legendary', 'rare', 'common']
const groups = computed(() =>
  ORDER.map((rarity) => ({
    rarity,
    label: RARITY[rarity].label,
    cards: DECK.filter((c) => c.rarity === rarity),
    have: DECK.filter((c) => c.rarity === rarity && store.cards[c.id]).length,
  })),
)
const progress = computed(() => store.cardProgress())
</script>

<template>
  <main class="page">
    <div class="topbar">
      <button @click="router.back()">← 返回</button>
      <h1>西游记图鉴</h1>
      <span class="muted">{{ progress.have }} / {{ progress.total }}</span>
    </div>
    <p class="muted hint">读完一遍就有机会抽到一张。多读几遍，把 24 位人物都集齐吧！</p>

    <section v-for="g in groups" :key="g.rarity" class="group">
      <h2>{{ g.label }} <small class="muted">{{ g.have }} / {{ g.cards.length }}</small></h2>
      <div class="grid">
        <CardFace v-for="c in g.cards" :key="c.id" :card="c" :back="!store.cards[c.id]"
                  :count="store.cards[c.id]?.count" />
      </div>
    </section>
  </main>
</template>

<style scoped>
.hint { font-size: 20px; margin-bottom: 20px; }
.group { margin-bottom: 28px; }
.group h2 { font-size: 26px; margin: 0 0 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, 168px); gap: 18px; }
</style>
