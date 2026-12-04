const redactions: RegExp[] = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  /\b\d{5}-\d{4}\b/g,
  /\b(?:GIR\s?0AA|(?:[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}))\b/gi,
  /\b(?:\d{1,6}\s+(?:[A-Z0-9.'-]+\s+){0,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|court|ct|close|crescent|way|place|pl)\.?)\b/gi,
  /\b(?:\d[ -]?){12,18}\d\b/g,
  /\b(?:\+?\d[\d\s().-]{8,}\d)\b/g,
];

export function stripPersonalInfo(value: string): string {
  return redactions.reduce(
    (result, pattern) => result.replace(pattern, '[removed]'),
    value,
  );
}
