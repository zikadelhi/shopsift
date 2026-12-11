import type { Mismatch, Score, ScoreBreakdown } from './types';
import { productHeading, productHeadingLink } from './productHeading';

export const MISMATCH_CONFIDENCE_MIN = 0.85;

export interface ProductAnnotationOptions {
  hasTickedCriteria: boolean;
  loading: boolean;
  score: Score | null;
  mustHaveUnverified?: boolean;
  unverifiedReason?: string;
  tooltip: string;
  scoreBreakdown?: ScoreBreakdown;
  mismatches: Mismatch[];
}

interface PopoverController {
  element: HTMLElement;
  anchor: HTMLElement | null;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

const badgeBreakdowns = new WeakMap<HTMLElement, ScoreBreakdown>();
const popoversByDoc = new WeakMap<Document, PopoverController>();

export function renderProductAnnotations(
  tile: HTMLElement,
  options: ProductAnnotationOptions,
): void {
  let root = tile.querySelector<HTMLElement>(
    '[data-shopsift-product-annotation]',
  );
  const mismatches = options.mismatches.filter(
    (mismatch) => mismatch.confidence >= MISMATCH_CONFIDENCE_MIN,
  );
  const hasBadge = options.hasTickedCriteria;
  const hasMismatch = mismatches.length > 0;
  const imageContainer = findProductImageContainer(tile);

  if (!hasBadge) {
    const existingBadge = tile.querySelector<HTMLElement>(
      '.shopsift-fit-badge',
    );
    if (existingBadge) {
      closePopoverForAnchor(tile.ownerDocument, existingBadge);
      badgeBreakdowns.delete(existingBadge);
    }
    existingBadge?.parentElement?.classList.remove('shopsift-score-anchor');
    existingBadge?.remove();
  }

  const hasUnverified =
    hasBadge && !options.loading && Boolean(options.score?.unknown);
  const hasUnverifiedReason =
    hasBadge && !options.loading && Boolean(options.unverifiedReason);
  const needsRoot =
    hasMismatch ||
    hasUnverified ||
    hasUnverifiedReason ||
    (hasBadge && !imageContainer);

  if (!needsRoot) {
    root?.remove();
    tile.classList.remove('shopsift-mismatch');
    if (!hasBadge) return;
  } else {
    if (!root) {
      root = tile.ownerDocument.createElement('div');
      root.dataset.shopsiftProductAnnotation = 'true';
      const link = productHeadingLink(tile);
      const heading = link
        ? productHeading(tile, link)
        : tile.querySelector('h2');
      if (heading) {
        (link?.contains(heading) ? link : heading).after(root);
      } else {
        tile.prepend(root);
      }
    }

    root.replaceChildren();
    tile.classList.toggle('shopsift-mismatch', hasMismatch);
  }

  if (hasBadge) {
    let badge = tile.querySelector<HTMLElement>('.shopsift-fit-badge');
    if (!badge) {
      badge = tile.ownerDocument.createElement('span');
      badge.className = 'shopsift-fit-badge';
    }
    const scoreValue = options.score?.score ?? null;
    const scoreBand =
      options.mustHaveUnverified && scoreValue !== null && scoreValue >= 8
        ? 'medium'
        : getScoreBand(scoreValue);
    badge.textContent = options.loading
      ? '…'
      : scoreValue == null
        ? '?'
        : `${scoreValue}/10`;
    badge.dataset.score = scoreValue == null ? 'unknown' : String(scoreValue);
    if (scoreBand) {
      badge.dataset.scoreBand = scoreBand;
    } else {
      delete badge.dataset.scoreBand;
    }
    badge.title = options.tooltip;
    const accessibleScore =
      scoreValue == null
        ? ''
        : options.mustHaveUnverified
          ? `Provisional score (${scoreValue}/10); must-have unverified`
          : `${getScoreBandLabel(scoreBand)} match (${scoreValue}/10)`;
    badge.setAttribute(
      'aria-label',
      [accessibleScore, options.tooltip].filter(Boolean).join('. '),
    );

    if (options.scoreBreakdown) {
      badgeBreakdowns.set(badge, options.scoreBreakdown);
      badge.tabIndex = 0;
      bindBadgePopoverEvents(badge);
      refreshPopoverIfOpen(badge, options.scoreBreakdown, scoreBand);
    } else {
      badgeBreakdowns.delete(badge);
      closePopoverForAnchor(tile.ownerDocument, badge);
    }

    if (imageContainer) {
      const scoreAnchor = imageContainer.parentElement ?? imageContainer;
      scoreAnchor.classList.add('shopsift-score-anchor');
      scoreAnchor.append(badge);
    } else {
      root?.append(badge);
    }
  }

  if (!root) return;

  if (hasUnverified) {
    const unknown = tile.ownerDocument.createElement('span');
    unknown.className = 'shopsift-unverified-count';
    unknown.textContent = options.mustHaveUnverified
      ? `Must-have unverified · ${options.score?.unknown} unverified`
      : `${options.score?.unknown} unverified`;
    root.append(unknown);
  }

  if (hasUnverifiedReason) {
    const reason = tile.ownerDocument.createElement('span');
    reason.className = 'shopsift-unverified-count';
    reason.textContent = options.unverifiedReason ?? '';
    root.append(reason);
  }

  if (hasMismatch) {
    const mismatch = tile.ownerDocument.createElement('span');
    mismatch.className = 'shopsift-mismatch-chip';
    mismatch.textContent = '⚠ Title vs specs';
    mismatch.title = mismatches
      .map(
        ({ claimQuote, specQuote }) =>
          `Claim: “${claimQuote}”\nSpec: “${specQuote}”`,
      )
      .join('\n\n');
    mismatch.setAttribute('aria-label', mismatch.title);
    root.append(mismatch);
  }
}

function findProductImageContainer(tile: HTMLElement): HTMLElement | null {
  const image = tile.querySelector<HTMLImageElement>('img.s-image');
  if (!image) return null;

  return (
    tile.querySelector<HTMLElement>('.s-product-image-container') ??
    image.closest<HTMLElement>('.s-image-fixed-height') ??
    image.parentElement
  );
}

type ScoreBand = 'low' | 'medium' | 'high';

function getScoreBand(score: number | null): ScoreBand | null {
  if (score == null) return null;
  if (score <= 4) return 'low';
  if (score <= 7) return 'medium';
  return 'high';
}

function getScoreBandLabel(band: ScoreBand | null): string {
  switch (band) {
    case 'low':
      return 'Weak';
    case 'medium':
      return 'Moderate';
    case 'high':
      return 'Strong';
    default:
      return '';
  }
}

function getOrCreatePopover(doc: Document): PopoverController {
  const existing = popoversByDoc.get(doc);
  if (existing) return existing;

  const element = doc.createElement('div');
  element.className = 'shopsift-score-popover';
  element.setAttribute('role', 'tooltip');
  element.hidden = true;

  const controller: PopoverController = {
    element,
    anchor: null,
    closeTimer: null,
  };

  element.addEventListener('mouseenter', () => {
    if (controller.closeTimer) {
      clearTimeout(controller.closeTimer);
      controller.closeTimer = null;
    }
  });

  element.addEventListener('mouseleave', () => {
    schedulePopoverClose(doc);
  });

  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !controller.element.hidden) {
      closePopover(doc);
    }
  });

  popoversByDoc.set(doc, controller);
  return controller;
}

function bindBadgePopoverEvents(badge: HTMLElement): void {
  if (badge.dataset.shopsiftPopoverBound === 'true') return;
  badge.dataset.shopsiftPopoverBound = 'true';

  const open = () => {
    const breakdown = badgeBreakdowns.get(badge);
    if (!breakdown) return;
    openPopover(badge, breakdown);
  };

  badge.addEventListener('mouseenter', open);
  badge.addEventListener('focusin', open);
  badge.addEventListener('mouseleave', () => {
    schedulePopoverClose(badge.ownerDocument);
  });
  badge.addEventListener('focusout', (event) => {
    const controller = popoversByDoc.get(badge.ownerDocument);
    const next = event.relatedTarget as Node | null;
    if (next && controller?.element.contains(next)) return;
    schedulePopoverClose(badge.ownerDocument);
  });
  badge.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const breakdown = badgeBreakdowns.get(badge);
    if (!breakdown) return;
    const controller = popoversByDoc.get(badge.ownerDocument);
    if (
      controller &&
      !controller.element.hidden &&
      controller.anchor === badge
    ) {
      closePopover(badge.ownerDocument);
    } else {
      openPopover(badge, breakdown);
    }
  });
}

function openPopover(badge: HTMLElement, breakdown: ScoreBreakdown): void {
  const doc = badge.ownerDocument;
  const controller = getOrCreatePopover(doc);
  if (controller.closeTimer) {
    clearTimeout(controller.closeTimer);
    controller.closeTimer = null;
  }

  if (controller.anchor && controller.anchor !== badge) {
    restoreSavedTitle(controller.anchor);
  }

  if (badge.title) {
    badge.dataset.shopsiftSavedTitle = badge.title;
    badge.removeAttribute('title');
  }

  controller.anchor = badge;
  renderPopoverContent(
    controller.element,
    breakdown,
    (badge.dataset.scoreBand as ScoreBand | undefined) ?? null,
  );

  if (!controller.element.isConnected && doc.body) {
    doc.body.append(controller.element);
  }

  controller.element.hidden = false;
  positionPopover(controller.element, badge);
}

function refreshPopoverIfOpen(
  badge: HTMLElement,
  breakdown: ScoreBreakdown,
  scoreBand: ScoreBand | null,
): void {
  const controller = popoversByDoc.get(badge.ownerDocument);
  if (!controller || controller.element.hidden || controller.anchor !== badge) {
    return;
  }
  renderPopoverContent(controller.element, breakdown, scoreBand);
  positionPopover(controller.element, badge);
}

function schedulePopoverClose(doc: Document): void {
  const controller = popoversByDoc.get(doc);
  if (!controller) return;
  if (controller.closeTimer) clearTimeout(controller.closeTimer);
  controller.closeTimer = setTimeout(() => {
    closePopover(doc);
  }, 120);
}

function closePopoverForAnchor(doc: Document, anchor: HTMLElement): void {
  const controller = popoversByDoc.get(doc);
  if (controller && controller.anchor === anchor) {
    closePopover(doc);
  }
}

function closePopover(doc: Document): void {
  const controller = popoversByDoc.get(doc);
  if (!controller) return;
  if (controller.closeTimer) {
    clearTimeout(controller.closeTimer);
    controller.closeTimer = null;
  }
  if (controller.anchor) {
    restoreSavedTitle(controller.anchor);
    controller.anchor = null;
  }
  controller.element.hidden = true;
}

function restoreSavedTitle(badge: HTMLElement): void {
  const saved = badge.dataset.shopsiftSavedTitle;
  if (saved !== undefined) {
    badge.title = saved;
    delete badge.dataset.shopsiftSavedTitle;
  }
}

function positionPopover(popover: HTMLElement, badge: HTMLElement): void {
  const doc = badge.ownerDocument;
  const view = doc.defaultView;
  const viewportWidth = view?.innerWidth || 1024;
  const viewportHeight = view?.innerHeight || 768;

  const badgeRect = badge.getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const width = popRect.width || 300;
  const height = popRect.height || 200;
  const margin = 8;
  const gap = 6;

  let left = badgeRect.right - width;
  left = Math.max(margin, Math.min(left, viewportWidth - width - margin));

  const spaceBelow = viewportHeight - badgeRect.bottom - gap - margin;
  const spaceAbove = badgeRect.top - gap - margin;
  let top = badgeRect.bottom + gap;
  if (spaceBelow < height && spaceAbove > spaceBelow) {
    top = Math.max(margin, badgeRect.top - height - gap);
  }

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function renderPopoverContent(
  container: HTMLElement,
  breakdown: ScoreBreakdown,
  scoreBand: ScoreBand | null,
): void {
  const doc = container.ownerDocument;
  container.replaceChildren();

  const header = doc.createElement('div');
  header.className = 'shopsift-popover-header';

  const pill = doc.createElement('span');
  pill.className = 'shopsift-popover-score';
  pill.textContent = breakdown.score == null ? '?' : `${breakdown.score}/10`;
  if (scoreBand) pill.dataset.scoreBand = scoreBand;

  const headerText = doc.createElement('div');
  headerText.className = 'shopsift-popover-title-group';

  const title = doc.createElement('div');
  title.className = 'shopsift-popover-title';
  title.textContent =
    breakdown.score == null
      ? 'Score unverified'
      : `${getScoreBandLabel(scoreBand)} match`;

  const subtitle = doc.createElement('div');
  subtitle.className = 'shopsift-popover-subtitle';
  if (breakdown.score !== null && breakdown.knownWeight > 0) {
    const parts = [
      `${breakdown.metWeight}/${breakdown.knownWeight} total weight met`,
    ];
    if (breakdown.unknown > 0) {
      parts.push(`${breakdown.unknown} unverified (0 pts)`);
    }
    subtitle.textContent = parts.join(' · ');
  } else {
    subtitle.textContent = 'No verified criteria to score yet';
  }

  headerText.append(title, subtitle);
  header.append(pill, headerText);
  container.append(header);

  if (breakdown.statusReason) {
    const notice = doc.createElement('div');
    notice.className = 'shopsift-popover-notice';
    notice.textContent = breakdown.statusReason;
    container.append(notice);
  }

  if (breakdown.cappedByMust) {
    const capNotice = doc.createElement('div');
    capNotice.className = 'shopsift-popover-notice shopsift-popover-notice-cap';
    capNotice.textContent =
      'Capped at 3/10 because a Must-have criterion was not met.';
    container.append(capNotice);
  } else if (breakdown.mustHaveUnverified && breakdown.score !== null) {
    const provNotice = doc.createElement('div');
    provNotice.className = 'shopsift-popover-notice';
    provNotice.textContent =
      'Capped at 6/10 — at least one Must-have criterion is unverified.';
    container.append(provNotice);
  }

  const list = doc.createElement('ul');
  list.className = 'shopsift-popover-list';

  for (const item of breakdown.items) {
    const row = doc.createElement('li');
    row.className = 'shopsift-popover-item';
    row.dataset.status = item.status;

    const icon = doc.createElement('span');
    icon.className = 'shopsift-popover-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent =
      item.status === 'yes' ? '✓' : item.status === 'no' ? '✕' : '?';

    const body = doc.createElement('div');
    body.className = 'shopsift-popover-item-body';

    const topRow = doc.createElement('div');
    topRow.className = 'shopsift-popover-item-top';

    const label = doc.createElement('span');
    label.className = 'shopsift-popover-item-label';
    label.textContent = item.label;

    const meta = doc.createElement('span');
    meta.className = 'shopsift-popover-item-meta';
    const importanceLabel = item.importance === 'must' ? 'Must' : 'Nice';
    const statusLabel =
      item.status === 'yes'
        ? 'Met'
        : item.status === 'no'
          ? 'Not met'
          : 'Unverified';
    meta.textContent = `${importanceLabel} (${item.weight}×) · ${statusLabel}`;

    topRow.append(label, meta);
    body.append(topRow);

    const detailText = item.evidence
      ? `“${item.evidence}”`
      : item.unverifiedReason;
    if (detailText) {
      const detail = doc.createElement('div');
      detail.className = 'shopsift-popover-item-detail';
      detail.textContent = detailText;
      body.append(detail);
    }

    row.append(icon, body);
    list.append(row);
  }

  container.append(list);

  const footer = doc.createElement('div');
  footer.className = 'shopsift-popover-footer';
  footer.textContent =
    'Weights: Must = 2×, Nice = 1×. Unverified criteria earn 0 points.';
  container.append(footer);
}
