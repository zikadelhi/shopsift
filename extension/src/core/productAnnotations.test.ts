import { describe, expect, it } from 'vitest';
import { renderProductAnnotations } from './productAnnotations';
import type { Mismatch, Score, ScoreBreakdown } from './types';

const mismatches: Mismatch[] = [
  {
    claim: 'cotton',
    claimQuote: '100% cotton',
    specQuote: '78% polyester',
    confidence: 0.9,
  },
  {
    claim: 'wool',
    claimQuote: '100% wool',
    specQuote: '78% polyester',
    confidence: 0.84,
  },
];

function createTile(): HTMLDivElement {
  const tile = document.createElement('div');
  tile.innerHTML = '<h2>Product title</h2>';
  return tile;
}

describe('Amazon product annotations', () => {
  it('displays the reason when product details could not be checked', () => {
    const tile = createTile();
    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score: null,
      tooltip: 'Product specifications are unavailable',
      unverifiedReason: 'Product details could not be verified.',
      mismatches: [],
    });
    expect(tile.querySelector('.shopsift-unverified-count')?.textContent).toBe(
      'Product details could not be verified.',
    );
  });

  it('marks a high score provisional when a must-have is unverified', () => {
    const tile = createTile();
    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score: {
        productId: 'B012345678',
        score: 10,
        met: 1,
        unmet: 0,
        unknown: 1,
        cappedByMust: false,
      },
      mustHaveUnverified: true,
      tooltip: 'Waterproof: unknown',
      mismatches: [],
    });
    const badge = tile.querySelector<HTMLElement>('.shopsift-fit-badge');
    expect(badge?.dataset.scoreBand).toBe('medium');
    expect(badge?.getAttribute('aria-label')).toContain('must-have unverified');
    expect(tile.querySelector('.shopsift-unverified-count')?.textContent).toBe(
      'Must-have unverified · 1 unverified',
    );
  });

  it('shows a score badge, unverified count, and native tooltip', () => {
    const tile = createTile();
    const score: Score = {
      productId: 'B012345678',
      score: 8,
      met: 2,
      unmet: 0,
      unknown: 1,
      cappedByMust: false,
    };

    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score,
      tooltip: 'Induction compatible: yes',
      mismatches: [],
    });

    const badge = tile.querySelector<HTMLElement>('.shopsift-fit-badge');
    expect(badge?.textContent).toBe('8/10');
    expect(badge?.dataset.score).toBe('8');
    expect(badge?.dataset.scoreBand).toBe('high');
    expect(badge?.title).toBe('Induction compatible: yes');
    expect(badge?.getAttribute('aria-label')).toBe(
      'Strong match (8/10). Induction compatible: yes',
    );
    expect(tile.querySelector('.shopsift-unverified-count')?.textContent).toBe(
      '1 unverified',
    );
  });

  it('overlays the score on the product image and keeps uncertainty separate', () => {
    const tile = createTile();
    tile.innerHTML = `
      <div class="score-area">
        <span>Best Seller</span>
        <div class="s-product-image-container">
          <a href="/dp/B012345678"><img class="s-image" /></a>
        </div>
      </div>
      <h2>Product title</h2>
    `;
    const score: Score = {
      productId: 'B012345678',
      score: 10,
      met: 3,
      unmet: 0,
      unknown: 2,
      cappedByMust: false,
    };

    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score,
      tooltip: 'Product matches all verified criteria',
      mismatches: [],
    });

    const badge = tile.querySelector<HTMLElement>('.shopsift-fit-badge');
    const scoreArea = tile.querySelector('.score-area');
    expect(badge?.textContent).toBe('10/10');
    expect(badge?.dataset.score).toBe('10');
    expect(badge?.parentElement).toBe(scoreArea);
    expect(scoreArea?.classList.contains('shopsift-score-anchor')).toBe(true);
    expect(
      tile.querySelector('[data-shopsift-product-annotation]')?.textContent,
    ).toContain('2 unverified');
  });

  it.each([
    [4, 'low', 'Weak match (4/10)'],
    [5, 'medium', 'Moderate match (5/10)'],
    [7, 'medium', 'Moderate match (7/10)'],
    [8, 'high', 'Strong match (8/10)'],
  ] as const)('categorizes score %s', (value, band, label) => {
    const tile = createTile();
    const score: Score = {
      productId: 'B012345678',
      score: value,
      met: 2,
      unmet: 0,
      unknown: 0,
      cappedByMust: false,
    };

    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score,
      tooltip: '',
      mismatches: [],
    });

    const badge = tile.querySelector<HTMLElement>('.shopsift-fit-badge');
    expect(badge?.dataset.scoreBand).toBe(band);
    expect(badge?.getAttribute('aria-label')).toBe(label);
  });

  it('shows loading and unverified states without rendering a false score', () => {
    const tile = createTile();
    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: true,
      score: null,
      tooltip: 'Checking product specifications',
      mismatches: [],
    });
    expect(tile.querySelector('.shopsift-fit-badge')?.textContent).toBe('…');
    expect(tile.querySelector('.shopsift-unverified-count')).toBeNull();

    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score: null,
      tooltip: 'Specs unverified',
      mismatches: [],
    });
    expect(tile.querySelector('.shopsift-fit-badge')?.textContent).toBe('?');
    expect(tile.querySelector<HTMLElement>('.shopsift-fit-badge')?.title).toBe(
      'Specs unverified',
    );
  });

  it('renders only high-confidence mismatches independently of criteria', () => {
    const tile = createTile();
    renderProductAnnotations(tile, {
      hasTickedCriteria: false,
      loading: false,
      score: null,
      tooltip: '',
      mismatches,
    });

    expect(tile.classList.contains('shopsift-mismatch')).toBe(true);
    expect(tile.querySelector('.shopsift-fit-badge')).toBeNull();
    const mismatchChip = tile.querySelector<HTMLElement>(
      '.shopsift-mismatch-chip',
    );
    expect(mismatchChip?.title).toContain('100% cotton');
    expect(mismatchChip?.title).not.toContain('100% wool');
  });

  it('removes score annotations when no criteria are ticked', () => {
    const tile = createTile();
    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score: null,
      tooltip: 'Specs unverified',
      mismatches: [],
    });
    renderProductAnnotations(tile, {
      hasTickedCriteria: false,
      loading: false,
      score: null,
      tooltip: '',
      mismatches: [],
    });

    expect(tile.querySelector('[data-shopsift-product-annotation]')).toBeNull();
    expect(tile.classList.contains('shopsift-mismatch')).toBe(false);
  });

  it('shows a score breakdown overlay on mouseover and closes on Escape', () => {
    const tile = createTile();
    document.body.append(tile);
    const scoreBreakdown: ScoreBreakdown = {
      score: 6,
      met: 1,
      unmet: 1,
      unknown: 1,
      knownWeight: 3,
      metWeight: 2,
      cappedByMust: false,
      mustHaveUnverified: false,
      statusReason: null,
      items: [
        {
          id: 'c1',
          label: 'Dual motor',
          importance: 'must',
          weight: 2,
          status: 'yes',
          confidence: 0.95,
          evidence: 'Dual motor lift',
          unverifiedReason: null,
        },
        {
          id: 'c2',
          label: 'Cable tray',
          importance: 'nice',
          weight: 1,
          status: 'no',
          confidence: 0.9,
          evidence: 'No cable tray included',
          unverifiedReason: null,
        },
        {
          id: 'c3',
          label: 'Memory presets',
          importance: 'nice',
          weight: 1,
          status: 'unknown',
          confidence: 0.8,
          evidence: null,
          unverifiedReason: 'Not mentioned in listing',
        },
      ],
    };

    renderProductAnnotations(tile, {
      hasTickedCriteria: true,
      loading: false,
      score: {
        productId: 'B012345678',
        score: 6,
        met: 1,
        unmet: 1,
        unknown: 1,
        cappedByMust: false,
      },
      tooltip: 'Dual motor: yes',
      scoreBreakdown,
      mismatches: [],
    });

    const badge = tile.querySelector<HTMLElement>('.shopsift-fit-badge')!;
    badge.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));

    const popover = document.body.querySelector<HTMLElement>(
      '.shopsift-score-popover',
    );
    expect(popover).not.toBeNull();
    expect(popover?.hidden).toBe(false);
    expect(badge.title).toBe('');
    expect(popover?.textContent).toContain('6/10');
    expect(popover?.textContent).toContain('2/3 total weight met');
    expect(popover?.textContent).toContain('1 unverified (0 pts)');
    expect(popover?.textContent).toContain('Dual motor');
    expect(popover?.textContent).toContain('Must (2×) · Met');
    expect(popover?.textContent).toContain('“Dual motor lift”');
    expect(popover?.textContent).toContain('Memory presets');
    expect(popover?.textContent).toContain('Not mentioned in listing');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(popover?.hidden).toBe(true);
    expect(badge.title).toBe('Dual motor: yes');
    tile.remove();
    popover?.remove();
  });
});

describe('productAnnotations performance', () => {
  it('renders 20 tiles within 50ms', () => {
    const tiles = Array.from({ length: 20 }, () => createTile());
    const score: Score = {
      productId: 'test',
      score: 8,
      met: 3,
      unmet: 0,
      unknown: 1,
      cappedByMust: false,
    };
    const tileMismatches: Mismatch[] = [
      {
        claim: 'test',
        claimQuote: 'Claim',
        specQuote: 'Spec',
        confidence: 0.9,
      },
    ];

    const startedAt = performance.now();
    for (const tile of tiles) {
      renderProductAnnotations(tile, {
        hasTickedCriteria: true,
        loading: false,
        score,
        tooltip: 'Test tooltip',
        mismatches: tileMismatches,
      });
    }
    const elapsed = performance.now() - startedAt;

    expect(elapsed).toBeLessThan(50);
  });

  it('renders 20 tiles with loading state within 50ms', () => {
    const tiles = Array.from({ length: 20 }, () => createTile());

    const startedAt = performance.now();
    for (const tile of tiles) {
      renderProductAnnotations(tile, {
        hasTickedCriteria: true,
        loading: true,
        score: null,
        tooltip: 'Loading...',
        mismatches: [],
      });
    }
    const elapsed = performance.now() - startedAt;

    expect(elapsed).toBeLessThan(50);
  });
});
