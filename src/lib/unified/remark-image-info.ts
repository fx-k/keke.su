import { visit } from 'unist-util-visit'
import type { Plugin } from 'unified'
import type { Image, Root } from 'mdast'
import { images } from '@/generated/post-images'
import { getImageInfo } from '@/common/image'

const remarkImageInfo: Plugin<[], Root> = () => {
  return async tree => {
    const promises: (() => Promise<void>)[] = []
    visit(tree, 'image', (node: Image) => {
      promises.push(async () => {
        const cached = images[node.url]
        const props = cached ? { src: node.url, ...cached } : await getImageInfo(node.url)

        node.data = {
          hProperties: props,
        }
      })
    })
    await Promise.allSettled(promises.map(t => t()))
  }
}

export default remarkImageInfo
