export type SiteSection = 'gay' | 'straight'

export function parseVideoTags(tags ? : string | null): string[] {
  if (!tags) return []
  return tags
    .split(',')
    .map((t) => t.trim().replace(/^#/, '').toLowerCase())
    .filter(Boolean)
}

export function isStraightVideo(video: { tags ? : string | null;section ? : string | null }): boolean {
  const tagList = parseVideoTags(video.tags)
  return tagList.includes('straight') || tagList.includes('str8')
}

export function isGayVideo(video: { tags ? : string | null;section ? : string | null }): boolean {
  const tagList = parseVideoTags(video.tags)
  return tagList.includes('gay') && !isStraightVideo(video)
}

export function isUntaggedSection(video: { tags ? : string | null;section ? : string | null }): boolean {
  return !isStraightVideo(video) && !isGayVideo(video)
}

export function formatCompactViews(n: number): string {
  if (!n || n < 0) return '0'
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return String(n)
}

export function formatShortDate(dateStr ? : string | null): string {
  if (!dateStr) return 'Recently'
  try {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return 'Recently'
  }
}