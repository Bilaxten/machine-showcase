import type { Early } from '../loader';
import type { Product } from '../types';
import { $, base } from './dom';

/** Progress bar: follows the real download (a short CSS transition smooths it); it never holds the loader back. */
export class LoaderBar {
  private target = 0;
  private bar = $('progress');
  private fill = this.bar.firstElementChild as HTMLElement;

  set(f: number) {
    this.target = Math.max(this.target, Math.min(1, f));
    this.fill.style.transform = `scaleX(${this.target.toFixed(4)})`;
    this.bar.setAttribute('aria-valuenow', String(Math.round(this.target * 100)));
  }

  finish() { this.set(1); }
}

export function showError(msg: string) {
  const el = $('error');
  el.hidden = false;
  el.textContent = msg;
  $('progress').hidden = true;
}

/** The product data. index.html already started index.json -> product.json -> model.glb; fall back to plain fetches if that failed. */
export async function fetchProduct(params: URLSearchParams): Promise<{ product: Product; early: Early | undefined }> {
  const earlyAll = (window as unknown as { __early?: Early }).__early;
  const early = earlyAll && earlyAll.base === new URL(base, document.baseURI).href ? earlyAll : undefined;
  let productId = early?.id;
  let product = (await early?.product?.catch(() => undefined)) as Product | undefined;
  productId = early?.id;
  if (!product || !productId) {
    const manifest = (await (await fetch(`${base}products/index.json`)).json()) as { default: string };
    productId = params.get('product') ?? manifest.default;
    product = (await (await fetch(`${base}products/${productId}/product.json`)).json()) as Product;
  }
  product.id = productId;
  return { product, early };
}

