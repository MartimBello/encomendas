export const ITEMS_PER_LABEL = 3;

export function labelCountForItems(itemCount: number) {
  return Math.ceil(itemCount / ITEMS_PER_LABEL);
}
