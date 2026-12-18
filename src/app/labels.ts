import { t, type Lang, type Product, type ProductUi } from '../types';

/** A label the product words itself (product.json `ui`), else the generic text. */
export const productLabel = (product: Product, key: keyof ProductUi, lang: Lang, fallback: string): string => {
  const v = product.ui?.[key];
  return v ? t(v, lang) : fallback;
};
