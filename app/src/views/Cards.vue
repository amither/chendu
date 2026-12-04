<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { groupByRarity } from '../lib/cards.js'
import CardFace from '../components/CardFace.vue'
import CardViewer from '../components/CardViewer.vue'

const store = useAppStore()
const router = useRouter()
// Everything comes from the resource pack; the app names no characters.
const groups = computed(() => groupByRarity(store.deck, store.cards))
const progress = computed(() => store.cardProgress())
// The card opened for a closer look; only collected cards can be opened.
const viewing = ref(null)
const open = (c) => { if (store.cards[c.id]) viewing.value = c }
</script>

<template>
  <main class="page">
    <div class="topbar">
      <button @click="router.back()">← 返回</button>
      <h1>西游记图鉴</h1>
      <span class="muted">{{ progress.have }} / {{ progress.total }}</span>
    </div>
    <p class="muted hint">连续打卡满 {{ store.settings.cards.everyDays }} 天就有一张卡。把 {{ progress.total }} 位人物都集齐吧！</p>

    <p v-if="!progress.total" class="muted hint">还没有卡片资源包。请家长运行 <code>python3 scripts/build_cards.py</code> 生成后再部署。</p>

    <section v-for="g in groups" :key="g.rarity" class="group">
      <h2>{{ g.label }} <small class="muted">{{ g.have }} / {{ g.cards.length }}</small></h2>
      <div class="grid">
        <CardFace v-for="c in g.cards" :key="c.id" :card="c" :back="!store.cards[c.id]"
                  :count="store.cards[c.id]?.count"
                  :class="{ clickable: !!store.cards[c.id] }"
                  @click="open(c)" />
      </div>
    </section>

    <CardViewer :card="viewing" :info="viewing && store.cards[viewing.id]" @close="viewing = null" />
  </main>
</template>

<style scoped>
.hint { font-size: 20px; margin-bottom: 20px; }
.group { margin-bottom: 28px; }
.group h2 { font-size: 26px; margin: 0 0 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, 168px); gap: 18px; }
</style>
