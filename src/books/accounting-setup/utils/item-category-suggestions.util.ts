import { ItemCategoryAccountTitlePrefixes } from '../../item-management/item-category/utils/item-category-accounting.util';

/** A category suggested for an own chart, with the account titles (or list) it comes from (decision 2026-12-15). */
export type ItemCategorySuggestion = { name: string; basedOn: string[] };

export const ItemCategorySuggestionLimit = 50;

export const ItemCategoryAiPrompt = `You suggest top-level item categories for a company's accounting software.
You receive "accounts" (title, type) from its own Chart of Accounts and, optionally, "rows" from a list of categories it uploaded.
Return JSON only: {"categories":[{"name":"<category name>","basedOn":["<account title from the input>"]}]}
Suggest a category only when account titles name a product line, for example "Inventory - Cameras" and "Sales - Cameras" give "Cameras".
Put every account title the category comes from in basedOn, copied exactly. Use each uploaded row as a category and add the matching account titles.
Do not invent categories from generic accounts such as "Inventory" or "Sales"; return {"categories":[]} when nothing fits.
At most ${ItemCategorySuggestionLimit} categories.`;

const clean = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 250) : '');

/** Merges suggestions by name (case-insensitive), keeping each source title once. */
function mergeByName(items: ItemCategorySuggestion[]) {
  const byName = new Map<string, ItemCategorySuggestion>();
  for (const item of items) {
    const key = item.name.toLowerCase();
    const current = byName.get(key);
    if (current) current.basedOn = [...new Set([...current.basedOn, ...item.basedOn])];
    else byName.set(key, { name: item.name, basedOn: [...new Set(item.basedOn)] });
  }
  return [...byName.values()].slice(0, ItemCategorySuggestionLimit);
}

/**
 * Without AI: a title shaped "<prefix> - <name>", where the prefix is one the Item Categories module uses for its accounts
 * (Inventory, Sales, Cost of Sales, Expense), suggests <name>. Generic titles suggest nothing.
 */
export function suggestCategoriesFromTitles(titles: readonly string[]): ItemCategorySuggestion[] {
  const prefixes = ItemCategoryAccountTitlePrefixes.map((prefix) => prefix.toLowerCase());
  return mergeByName(
    titles.flatMap((title) => {
      const [prefix, ...rest] = title.split(' - ');
      const name = rest.join(' - ').trim();
      return name && prefixes.includes(prefix.trim().toLowerCase()) ? [{ name, basedOn: [title] }] : [];
    }),
  );
}

/** Without AI: each uploaded row's first filled cell is a category. */
export function categoriesFromList(rows: readonly string[][]): ItemCategorySuggestion[] {
  return mergeByName(
    rows.flatMap((row) => {
      const name = clean(row.find((cell) => cell.trim()));
      return name ? [{ name, basedOn: [] }] : [];
    }),
  );
}

/** Keeps named AI suggestions and only source titles that are really in the chart. */
export function sanitizeAiCategories(answer: { categories?: Array<{ name?: unknown; basedOn?: unknown }> }, titles: readonly string[]) {
  const known = new Map(titles.map((title) => [title.toLowerCase(), title]));
  return mergeByName(
    (Array.isArray(answer.categories) ? answer.categories : []).flatMap((item) => {
      const name = clean(item?.name);
      const basedOn = (Array.isArray(item?.basedOn) ? item.basedOn : []).flatMap((title) => {
        const match = known.get(clean(title).toLowerCase());
        return match ? [match] : [];
      });
      return name ? [{ name, basedOn }] : [];
    }),
  );
}
