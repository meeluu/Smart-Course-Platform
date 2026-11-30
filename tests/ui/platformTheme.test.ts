import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

it('主题变量不能直接引用自己，否则按钮和状态色会失效', () => {
  const css = readFileSync(resolve('src/styles/platform.css'), 'utf8')
  const selfReferences = [...css.matchAll(/(--[\w-]+)\s*:\s*var\(\s*\1\s*(?=[,)])/g)]
  expect(selfReferences.map((match) => match[1])).toEqual([])
})
