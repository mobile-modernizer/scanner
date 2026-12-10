import data from '../data/store-dates.json' with { type: 'json' };
import type { StoreDate, StoreDateId } from './types.ts';

/**
 * The store dates the scanner ships with (data/store-dates.json), in the
 * file's order, each with the day it was read. A date that moves is corrected
 * by a new scanner version. The file is imported, not read from a path at run
 * time, so that a bundler includes it.
 */
export const STORE_DATES: StoreDate[] = data.dates.map((d) => ({
  id: d.id as StoreDateId,
  store: d.store as StoreDate['store'],
  when: d.when,
  rule: d.rule,
  source: d.source,
  readOn: data.readOn,
}));
