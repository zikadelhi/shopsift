import { describe, expect, it } from 'vitest';
import {
  criterionCanonical,
  criterionHash,
  pageCanonical,
  pageHash,
} from './hash';
import type { Criterion, RawProductPage } from './types';
import {
  criterionCanonical as backendCriterionCanonical,
  sha256Hex as backendSha256Hex,
} from '../../../backend/supabase/functions/_shared/hash';
import { criterionCanonical as evalCriterionCanonical } from '../../../eval/src/hash';

describe('canonical hashes', () => {
  it('matches the criterion hash test vectors in extension and backend', async () => {
    const criteria: Criterion[] = [
      {
        id: 'induction',
        label: 'Induction compatible',
        attribute: ' induction_compatible ',
        type: 'boolean',
        operator: '=',
        value: true,
        importance: 'must',
        ticked: true,
      },
      {
        id: 'brightness',
        label: 'Peak brightness',
        attribute: 'peak_brightness',
        type: 'number',
        operator: '>=',
        value: 1000,
        unit: ' NITS ',
        importance: 'nice',
        ticked: true,
      },
    ];

    expect(criterionCanonical(criteria[0])).toBe(
      '{"attribute":"induction_compatible","operator":"=","unit":null,"value":true}',
    );
    expect(backendCriterionCanonical(criteria[0])).toBe(
      criterionCanonical(criteria[0]),
    );
    expect(evalCriterionCanonical(criteria[0])).toBe(
      criterionCanonical(criteria[0]),
    );
    expect(await criterionHash(criteria[0])).toBe(
      '28f0edff6c7384ec83da9fa4766b080673743c9b0fad2d683517507c3fbb8884',
    );
    expect(await criterionHash(criteria[1])).toBe(
      'ff06f40174f3edcabcaba5453c867739db3eb63b9ddba801e565561c0c41e2d9',
    );
    expect(await backendSha256Hex(criterionCanonical(criteria[0]))).toBe(
      '28f0edff6c7384ec83da9fa4766b080673743c9b0fad2d683517507c3fbb8884',
    );
    expect(await backendSha256Hex(criterionCanonical(criteria[1]))).toBe(
      'ff06f40174f3edcabcaba5453c867739db3eb63b9ddba801e565561c0c41e2d9',
    );
  });

  it('matches the page hash test vector', async () => {
    const page: Pick<RawProductPage, 'title' | 'bullets' | 'rows'> = {
      title: 'Tefal Pan 28 cm',
      bullets: ['Induction compatible', 'PFAS-free coating'],
      rows: [
        { key: 'Material', value: 'Aluminium' },
        { key: 'Diameter', value: '28 Centimetres' },
      ],
    };

    expect(pageCanonical(page)).toBe(
      'Tefal Pan 28 cm\nInduction compatible\nPFAS-free coating\nMaterial=Aluminium\nDiameter=28 Centimetres',
    );
    expect(await pageHash(page)).toBe(
      '5fbe450d1a002f9caa699236eb09cff430ac5dcaf1116aef0917c40648948400',
    );
    expect(await backendSha256Hex(pageCanonical(page))).toBe(
      '5fbe450d1a002f9caa699236eb09cff430ac5dcaf1116aef0917c40648948400',
    );
  });

  it('normalizes and sorts array values before hashing', async () => {
    const criterion: Criterion = {
      id: 'materials',
      label: 'Material',
      attribute: ' MATERIAL ',
      type: 'enum',
      operator: 'in',
      value: [' Cotton ', 'Linen'],
      importance: 'nice',
      ticked: true,
    };

    expect(criterionCanonical(criterion)).toBe(
      '{"attribute":"material","operator":"in","unit":null,"value":["cotton","linen"]}',
    );
    expect(backendCriterionCanonical(criterion)).toBe(
      criterionCanonical(criterion),
    );
    expect(await criterionHash(criterion)).toHaveLength(64);
  });

  it('canonicalizes a whitespace-only unit to null', async () => {
    const criterion: Criterion = {
      id: 'screen-size',
      label: 'Screen size',
      attribute: 'screen_size',
      type: 'number',
      operator: '>=',
      value: 55,
      unit: '   ',
      importance: 'nice',
      ticked: true,
    };

    expect(criterionCanonical(criterion)).toBe(
      '{"attribute":"screen_size","operator":">=","unit":null,"value":55}',
    );
    expect(backendCriterionCanonical(criterion)).toBe(
      criterionCanonical(criterion),
    );
    expect(await criterionHash(criterion)).toBe(
      await criterionHash({ ...criterion, unit: undefined }),
    );
  });
});
