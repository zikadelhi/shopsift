export function productHeadingLink(
  tile: HTMLElement,
): HTMLAnchorElement | null {
  for (const heading of tile.querySelectorAll('h2')) {
    const link =
      heading.querySelector<HTMLAnchorElement>('a[href]') ??
      heading.closest<HTMLAnchorElement>('a[href]');
    if (link) return link;
  }
  return null;
}

export function productHeading(
  tile: HTMLElement,
  link: HTMLAnchorElement,
): HTMLElement | null {
  const heading = link.querySelector<HTMLElement>('h2') ?? link.closest('h2');
  return heading && tile.contains(heading) ? heading : null;
}
