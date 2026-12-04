<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { groupBySeries } from '../lib/cards.js'
import CardFace from '../components/CardFace.vue'
import CardViewer from '../components/CardViewer.vue'

const store = useAppStore()
const router = useRouter()
// Everything comes from the resource pack; the app names no cards.
const series = computed(() => groupBySeries(store.deck, store.cards))
const progress = computed(() => store.cardProgress())
// The card opened for a closer look; only collected cards can be opened.
const viewing = ref(null)
const open = (c) => { if (store.cards[c.id]) viewing.value = c }
</script>

<template>
  <main class="page">
    <div class="topbar">
      <button @click="router.back()">← 返回</button>
      <h1>卡片图鉴</h1>
      <span class="muted">{{ progress.have }} / {{ progress.total }}</span>
    </div>
    <p class="muted hint">连续打卡满 {{ store.settings.cards.everyDays }} 天就有一张卡。把 {{ progress.total }} 张都集齐吧！</p>

    <p v-if="!progress.total" class="muted hint">还没有卡片资源包。请家长运行 <code>python3 scripts/build_cards.py</code> 生成后再部署。</p>

    <section v-for="s in series" :key="s.series" class="series">
      <h2 class="series-name">{{ s.series }} <small class="muted">{{ s.have }} / {{ s.total }}</small></h2>
      <div v-for="g in s.groups" :key="g.rarity" class="group">
        <h3>{{ g.label }} <small class="muted">{{ g.have }} / {{ g.cards.length }}</small></h3>
        <div class="grid">
          <CardFace v-for="c in g.cards" :key="c.id" :card="c" :back="!store.cards[c.id]"
                    :count="store.cards[c.id]?.count"
                    :class="{ clickable: !!store.cards[c.id] }"
                    @click="open(c)" />
        </div>
      </div>
    </section>

    <CardViewer :card="viewing" :info="viewing && store.cards[viewing.id]" @close="viewing = null" />
  </main>
</template>

<style scoped>
.hint { font-size: 20px; margin-bottom: 20px; }
.series { margin-bottom: 36px; }
.series-name { font-size: 30px; margin: 0 0 16px; padding-bottom: 8px; border-bottom: 2px solid var(--accent-soft); }
.group { margin-bottom: 22px; }
.group h3 { font-size: 22px; margin: 0 0 10px; color: var(--muted); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, 168px); gap: 18px; }
</style>
