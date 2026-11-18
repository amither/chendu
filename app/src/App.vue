<script setup>
import { onMounted } from 'vue'
import { useAppStore } from './stores/app.js'

const store = useAppStore()
onMounted(() => store.load())
</script>

<template>
  <RouterView v-if="store.loaded" />
</template>
