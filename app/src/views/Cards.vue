<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { groupByRarity } from '../lib/cards.js'
import CardFace from '../components/CardFace.vue'
import { RARITY } from '../lib/cards.js'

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

    <Teleport to="body">
      <div v-if="viewing" class="viewer" @click.self="viewing = null">
        <CardFace :card="viewing" :count="store.cards[viewing.id]?.count" size="full" />
        <p class="who">{{ viewing.name }}</p>
        <p class="muted sub">
          {{ RARITY[viewing.rarity].label }} · 已有 {{ store.cards[viewing.id]?.count }} 张
          <template v-if="store.cards[viewing.id]?.first"> · 第一次 {{ store.cards[viewing.id].first }}</template>
        </p>
        <button class="primary" @click="viewing = null">关闭</button>
      </div>
    </Teleport>
  </main>
</template>

<style scoped>
.hint { font-size: 20px; margin-bottom: 20px; }
.viewer {
  position: fixed; inset: 0; z-index: 40; padding: 24px;
  background: rgba(40, 30, 20, .62); backdrop-filter: blur(3px);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  animation: fade-in .15s ease-out;
}
.viewer :deep(.card-face) { animation: lift .2s ease-out; }
.who { font-size: 40px; font-weight: 700; color: #fff; margin: 6px 0 0; }
.sub { color: #efe6d8; margin: 0 0 6px; }
@keyframes fade-in { from { opacity: 0; } }
@keyframes lift { from { opacity: 0; transform: scale(.94); } }
.group { margin-bottom: 28px; }
.group h2 { font-size: 26px; margin: 0 0 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, 168px); gap: 18px; }
</style>
