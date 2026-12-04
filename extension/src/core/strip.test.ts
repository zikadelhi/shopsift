import { describe, expect, it } from 'vitest';
import { stripPersonalInfo } from '../../../backend/supabase/functions/_shared/strip';

describe('chat transcript personal-information stripping', () => {
  it('redacts contact and address details while preserving ordinary context', () => {
    const result = stripPersonalInfo(
      'For my baby, email me at parent@example.com or 020 7946 0958. Deliver to 10 Downing Street, SW1A 2AA.',
    );

    expect(result).toContain('For my baby');
    expect(result).not.toContain('parent@example.com');
    expect(result).not.toContain('020 7946 0958');
    expect(result).not.toContain('10 Downing Street');
    expect(result).not.toContain('SW1A 2AA');
    expect(result.match(/\[removed\]/g)).toHaveLength(4);
  });

  it('redacts US ZIP+4 and long card-like digit runs', () => {
    const result = stripPersonalInfo(
      'Ship to 90210-1234; card 4111 1111 1111 1111.',
    );

    expect(result).not.toContain('90210-1234');
    expect(result).not.toContain('4111 1111 1111 1111');
  });

  it('redacts dash-separated card numbers', () => {
    expect(stripPersonalInfo('card 5500-0000-0000-0004 ok')).toBe(
      'card [removed] ok',
    );
  });
});
