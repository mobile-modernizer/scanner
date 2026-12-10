import { createHash } from 'node:crypto';
import type { CheckId, Finding } from './types.ts';

/**
 * Stable id of a finding: the first 16 hex characters of sha256(check \0 file \0 key).
 * The key describes the place by its code or setting, never by its line number,
 * so the id survives edits elsewhere in the file.
 */
export function fingerprint(check: CheckId, file: string, key: string): string {
  return createHash('sha256').update(`${check}\0${file}\0${key}`).digest('hex').slice(0, 16);
}

export function makeFinding(f: Omit<Finding, 'id'> & { key: string }): Finding {
  const { key, ...rest } = f;
  const finding: Finding = {
    id: fingerprint(rest.check, rest.evidence[0]?.file ?? '', key),
    check: rest.check,
    title: rest.title,
    rank: rest.rank,
    confidence: rest.confidence,
    platform: rest.platform,
    wcag: rest.wcag,
    evidence: rest.evidence,
    explanation: rest.explanation,
    fix: rest.fix,
  };
  if (rest.storeDate) finding.storeDate = rest.storeDate;
  if (rest.upgrade) finding.upgrade = true;
  if (rest.intended) finding.intended = rest.intended;
  return finding;
}
