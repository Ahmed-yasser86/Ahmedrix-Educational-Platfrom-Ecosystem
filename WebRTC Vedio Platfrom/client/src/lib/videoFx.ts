export const VIDEO_FILTERS = ['grayscale', 'sepia', 'noir', 'psychedelic'] as const;

export type VideoFilter = (typeof VIDEO_FILTERS)[number];

export function nextFilter(currentIndex: number): { name: VideoFilter; index: number } {
  const index = (currentIndex + 1) % VIDEO_FILTERS.length;
  return { name: VIDEO_FILTERS[index], index };
}

export function filterClass(filter: VideoFilter | null): string {
  return filter ? `filter-${filter}` : '';
}
