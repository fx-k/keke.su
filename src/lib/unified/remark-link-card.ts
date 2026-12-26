import { visit } from 'unist-util-visit'
import type { Plugin } from 'unified'
import { Paragraph, Root } from 'mdast'
import fetchSiteMetadata from 'fetch-site-metadata'
import { h } from 'hastscript'

// A slow third-party site must not block static generation of the article.
// fetch-site-metadata 0.2 overrides the caller's signal on the initial request.
async function getCardMetadata(url: string) {
  // The legacy tutorial demonstrates this literal URL. A card hides it and adds a thumbnail.
  if (url === 'http://v.youku.com/v_show/id_XMTI1MTY3MzQ4OA==.html?f=27434142') return null

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), 15000)
  })
  try {
    const metadata = await Promise.race([fetchSiteMetadata(url), timeout])
    if (!metadata) console.warn('[link-card] timed out, keeping link:', new URL(url).hostname)
    return metadata
  } finally {
    clearTimeout(timer)
  }
}

const remarkLinkCard: Plugin<[], Root> = () => {
  return async tree => {
    // 一个单独的 link 的 mdast 有什么特征？
    // 1. parent 是一个 paragraph
    // 2. parent 的 children 长度为 1，且该 child 的 type 为 text
    // 3. 不能在 list item 中
    const promises: (() => Promise<void>)[] = []
    visit(tree, 'paragraph', (node: Paragraph, idx, parent) => {
      const children = node.children || []
      if (
        children.length === 1 &&
        children[0].type === 'link' &&
        /^https?:\/\//.test(children[0].url) &&
        parent!.type !== 'listItem'
      ) {
        promises.push(async () => {
          const url = (children[0] as any).url
          const metadata = await getCardMetadata(url)

          if (metadata?.title && metadata.description) {
            const data = node.data || (node.data = {})
            const tagName = 'linkcard'

            data.hName = tagName
            data.hProperties = h(tagName, {
              url,
              title: metadata.title,
              description: metadata.description,
              image: metadata.image?.src,
              icon: metadata.icon,
            }).properties
          }
        })
      }
    })
    await Promise.allSettled(promises.map(p => p()))
  }
}

export default remarkLinkCard
