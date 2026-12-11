import { describe, expect, it } from 'vitest';
import {
  criterionSchema,
  msgSchema,
  registerRequestSchema,
} from '../../../backend/supabase/functions/_shared/schemas';

describe('backend Zod contracts', () => {
  it('accepts a valid registration request and rejects invalid field types', () => {
    expect(
      registerRequestSchema.safeParse({ browser: 'chrome/140' }).success,
    ).toBe(true);
    expect(registerRequestSchema.safeParse({ browser: 42 }).success).toBe(
      false,
    );
  });

  it('rejects a criterion whose value does not match its declared type', () => {
    expect(
      criterionSchema.safeParse({
        id: 'brightness',
        label: 'At least 1000 nits',
        attribute: 'peak_brightness',
        type: 'number',
        operator: '>=',
        value: '1000',
        unit: 'nits',
        importance: 'must',
        ticked: true,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown runtime message types', () => {
    expect(msgSchema.safeParse({ type: 'INVENTED_MESSAGE' }).success).toBe(
      false,
    );
    expect(msgSchema.safeParse({ type: 'OPEN_PANEL' }).success).toBe(true);
  });
});
