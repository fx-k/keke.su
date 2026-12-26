import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import glob from 'fast-glob'
import matter from 'gray-matter'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { visit } from 'unist-util-visit'
import { getPlaiceholder } from 'plaiceholder'
import sharp from 'sharp'

const root = fileURLToPath(new URL('../', import.meta.url))
const parser = unified().use(remarkParse)
const source = /^https:\/\/oss\.keke\.su\/image\/\d{4}\/\d{2}\/[a-f0-9]{32}\.(?:png|jpe?g|webp)$/
const hash = data => createHash('sha256').update(data).digest('hex')
const formats = ['avif', 'webp']
const recipe = { version: 1, width: 3840, avif: 60, webp: 75, sharp: sharp.versions.sharp }

export function findImages(markdown) {
  const urls = new Set()
  visit(parser.parse(markdown), 'image', node => {
    if (source.test(node.url)) urls.add(node.url)
  })
  return urls
}

async function download(url) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) {
    throw new Error('unexpected image response')
  }
  return Buffer.from(await res.arrayBuffer())
}

async function encode(buffer) {
  const {
    metadata: { width, height, pages, orientation },
    base64: lqip,
  } = await getPlaiceholder(buffer, { size: 16 })
  if (!width || !height || pages > 1 || orientation > 1) throw new Error('unsupported image')
  const files = {}
  const info = { width, height, lqip }
  for (const format of formats) {
    // Existing 1x/2x candidates round up to at least the intrinsic width, capped at 3840.
    const image = sharp(buffer).resize({ width: recipe.width, withoutEnlargement: true })
    const bytes = await (format === 'avif'
      ? image.avif({ quality: recipe.avif, chromaSubsampling: '4:2:0' })
      : image.webp({ quality: recipe.webp })
    ).toBuffer()
    const file = hash(bytes) + '.' + format
    files[file] = bytes
    info[format] = '/post-images/' + file
  }
  return { files, info }
}

async function restore(cache, key) {
  try {
    const info = JSON.parse(await fs.readFile(path.join(cache, key + '.json'), 'utf8'))
    if (!info.width || !info.height || !info.lqip) return
    const files = {}
    for (const format of formats) {
      const file = path.basename(info[format])
      const bytes = await fs.readFile(path.join(cache, file))
      if (hash(bytes) + '.' + format !== file) return
      files[file] = bytes
    }
    return { info, files }
  } catch {
    // A missing or incomplete build cache is safe to regenerate.
  }
}

export async function prepare(urls, base = root, read = download) {
  const output = path.join(base, 'public/post-images')
  const cache = path.join(base, '.next/cache/blog-images')
  const generated = path.join(base, 'src/generated')
  await fs.mkdir(generated, { recursive: true })
  await fs.mkdir(cache, { recursive: true })
  await fs.mkdir(output, { recursive: true })
  const entries = {}
  const stats = { generated: 0, reused: 0, fallback: 0 }
  const keep = new Set()
  // One image at a time to bound CPU and peak memory on small build machines.
  for (const url of new Set(urls)) {
    if (!source.test(url)) continue
    const key = hash(JSON.stringify([url, recipe]))
    try {
      const hit = await restore(cache, key)
      const { files, info } = hit || (await encode(await read(url)))
      for (const [name, bytes] of Object.entries(files)) {
        await fs.writeFile(path.join(output, name), bytes)
        keep.add(name)
        if (!hit) await fs.writeFile(path.join(cache, name), bytes)
      }
      if (!hit) await fs.writeFile(path.join(cache, key + '.json'), JSON.stringify(info))
      entries[url] = info
      stats[hit ? 'reused' : 'generated']++
    } catch (error) {
      stats.fallback++
      console.warn('[images] falling back to next/image:', path.basename(url), error.message)
    }
  }
  for (const file of await fs.readdir(output)) {
    if (/^[a-f0-9]{64}\.(avif|webp)$/.test(file) && !keep.has(file)) {
      await fs.unlink(path.join(output, file))
    }
  }
  await fs.writeFile(
    path.join(generated, 'post-images.js'),
    'export const images = ' + JSON.stringify(entries) + ';\n',
  )
  return stats
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  sharp.concurrency(1)
  sharp.cache(false)
  if (process.argv.includes('--offline')) {
    await fs.mkdir(path.join(root, 'src/generated'), { recursive: true })
    await fs.writeFile(
      path.join(root, 'src/generated/post-images.js'),
      'export const images = {};\n',
    )
    process.exit(0)
  }
  const urls = new Set()
  if (process.env.BLOG_STATIC_IMAGES !== '0') {
    for (const file of await glob('posts/**/*.mdx', { cwd: root, followSymbolicLinks: false })) {
      const post = matter(await fs.readFile(path.join(root, file), 'utf8'))
      if (!post.data.draft) for (const url of findImages(post.content)) urls.add(url)
    }
  }
  console.time('[images] processing')
  console.log('[images]', await prepare(urls))
  console.timeEnd('[images] processing')
}
