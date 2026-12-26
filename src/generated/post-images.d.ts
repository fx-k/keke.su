// Build-only lookup. Each article receives just its own image attributes.
export const images: Record<
  string,
  {
    width: number
    height: number
    lqip: string
    avif: string
    webp: string
  }
>
