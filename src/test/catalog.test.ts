import { describe, expect, it } from 'vitest';
import { filterTitles } from '@/lib/catalog';
describe('Catalog discovery', () => {
 it('shows films only in the films category', () => { expect(filterTitles('movies', '').map(t => t.id)).toEqual(['orbit', 'riviera']); });
 it('finds titles regardless of letter case and surrounding spaces', () => { expect(filterTitles('all', ' NEON ').map(t => t.id)).toEqual(['neon']); });
 it('combines the selected category and search', () => { expect(filterTitles('documentary', 'neon')).toEqual([]); });
});
