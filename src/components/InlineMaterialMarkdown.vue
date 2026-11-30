<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ text: string }>()
const parts = computed(() => {
  const spans = []
  let cursor = 0
  for (const match of props.text.matchAll(/`([^`\n]+)`|\*\*(\S(?:[^*\n]*?\S)?)\*\*|__(\S(?:[^_\n]*?\S)?)__/gu)) {
    const index = match.index
    if (index > cursor) spans.push({ offset: cursor, kind: 'text', text: props.text.slice(cursor, index) })
    spans.push({ offset: index, kind: match[1] === undefined ? 'strong' : 'code', text: match[1] ?? match[2] ?? match[3] ?? '' })
    cursor = index + match[0].length
  }
  if (cursor < props.text.length) spans.push({ offset: cursor, kind: 'text', text: props.text.slice(cursor) })
  return spans
})
</script>

<template>
  <span><template v-for="part in parts" :key="part.offset"><code v-if="part.kind === 'code'">{{ part.text }}</code><strong v-else-if="part.kind === 'strong'">{{ part.text }}</strong><template v-else>{{ part.text }}</template></template></span>
</template>
