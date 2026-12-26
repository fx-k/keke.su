import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { findImages, prepare } from './prepare-images.mjs'

const first = 'https://oss.keke.su/image/2026/09/' + 'a'.repeat(32) + '.png'
const second = first.replace('.png', '.jpg')
sharp.concurrency(1)

test('only content-addressed blog images, excluding code, HTML, mutable URLs and query strings', () => {
  const images = findImages(
    [
      '![](' + first + ')',
      '![](' + first + ')',
      '![](' + first + '?v=1)',
      '![](https://oss.keke.su/avatar.png)',
      '<img src="' + second + '" />',
      '```',
      '![](' + second + ')',
      '```',
    ].join('\n\n'),
  )
  assert.deepEqual([...images], [first])
})

test('incremental build reuses both formats, repairs corruption and isolates failed downloads', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'post-images-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const png = await sharp({ create: { width: 64, height: 32, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  let calls = 0
  const read = async url => {
    calls++
    if (url === second) throw Error('offline')
    return png
  }
  const build = urls => prepare(urls, root, read)
  const output = path.join(root, 'public/post-images')
  assert.deepEqual(await build([first, first, second]), { generated: 1, reused: 0, fallback: 1 })
  assert.equal(calls, 2)
  const files = await fs.readdir(output)
  assert.equal(files.length, 2)
  for (const file of files) {
    const meta = await sharp(path.join(output, file)).metadata()
    assert.deepEqual([meta.width, meta.height], [64, 32])
  }
  await fs.rm(output, { recursive: true })
  assert.equal((await build([first])).reused, 1)
  assert.equal(calls, 2)
  assert.deepEqual(await fs.readdir(output), files)
  await fs.writeFile(path.join(root, '.next/cache/blog-images', files[0]), 'broken')
  assert.equal((await build([first])).generated, 1)
  assert.equal(calls, 3)
  await build([])
  assert.deepEqual(await fs.readdir(output), [])
})
