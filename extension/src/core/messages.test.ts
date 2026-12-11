import { describe, expect, it } from 'vitest';
import {
  adDisplayModeChangedMessageSchema,
  adDisplayModeChangedResponseSchema,
  criteriaChangedMessageSchema,
  scoresFromContentMessageSchema,
  scoresUpdatedMessageSchema,
  specsProgressMessageSchema,
  specsStatusMessageSchema,
} from './messages';

describe('Sponsored listing display message contracts', () => {
  it('accepts only a valid display mode message shape', () => {
    expect(
      adDisplayModeChangedMessageSchema.safeParse({
        type: 'AD_DISPLAY_MODE_CHANGED',
        mode: 'mark',
      }).success,
    ).toBe(true);
    expect(
      adDisplayModeChangedMessageSchema.safeParse({
        type: 'AD_DISPLAY_MODE_CHANGED',
        mode: 'remove',
      }).success,
    ).toBe(true);
    expect(
      adDisplayModeChangedMessageSchema.safeParse({
        type: 'AD_DISPLAY_MODE_CHANGED',
        mode: 'show',
      }).success,
    ).toBe(false);
    expect(
      adDisplayModeChangedMessageSchema.safeParse({
        type: 'AD_DISPLAY_MODE_CHANGED',
        mode: 'mark',
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('validates background acknowledgements', () => {
    expect(
      adDisplayModeChangedResponseSchema.safeParse({ ok: true }).success,
    ).toBe(true);
    expect(
      adDisplayModeChangedResponseSchema.safeParse({ ok: 'yes' }).success,
    ).toBe(false);
  });

  it('validates extraction progress from content and status routed by the background', () => {
    const progress = {
      type: 'SPECS_PROGRESS',
      loading: 2,
      verified: 3,
      unverified: 1,
    };
    expect(specsProgressMessageSchema.safeParse(progress).success).toBe(true);
    expect(
      specsStatusMessageSchema.safeParse({
        ...progress,
        type: 'SPECS_STATUS',
        tabId: 7,
      }).success,
    ).toBe(true);
    expect(
      specsProgressMessageSchema.safeParse({
        ...progress,
        loading: -1,
      }).success,
    ).toBe(false);
  });

  it('validates criteria updates and scores routed through the background', () => {
    const criterion = {
      id: 'induction',
      label: 'Induction compatible',
      attribute: 'induction_compatible',
      type: 'boolean',
      operator: '=',
      value: true,
      importance: 'must',
      ticked: true,
    };
    expect(
      criteriaChangedMessageSchema.safeParse({
        type: 'CRITERIA_CHANGED',
        set: {
          id: 'criteria-set',
          productType: 'cookware',
          criteria: [criterion],
          version: 1,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      }).success,
    ).toBe(true);

    const score = {
      productId: 'B012345678',
      score: 8,
      met: 2,
      unmet: 0,
      unknown: 1,
      cappedByMust: false,
    };
    expect(
      scoresFromContentMessageSchema.safeParse({
        type: 'SCORES_UPDATED',
        scores: [score],
      }).success,
    ).toBe(true);
    expect(
      scoresUpdatedMessageSchema.safeParse({
        type: 'SCORES_UPDATED',
        tabId: 7,
        scores: [score],
      }).success,
    ).toBe(true);
  });
});
