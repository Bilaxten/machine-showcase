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

/**
 * The page cannot show the model (no WebGL, the download failed): the loader stops being a loader. The spinner and the progress
 * bar go, and a plain panel takes their place with the product's still image, what went wrong and what to try next.
 */
export function showError(msg: string, opts: { title?: string; hint?: string; reload?: string } = {}) {
  const loader = $('loader');
  loader.classList.add('failed');
  loader.classList.remove('has-poster');
  loader.querySelector('.poster')?.remove(); // the failure panel has its own still image
  loader.setAttribute('role', 'alert');
  document.body.dataset.state = 'error';
  const box = loader.querySelector<HTMLElement>('.box');
  const name = $('loader-name').textContent ?? '';
  const el = (tag: string, cls: string, text?: string) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const img = document.createElement('img');
  img.className = 'fail-img'; img.alt = ''; img.src = `${base}og.png`;
  img.addEventListener('error', () => img.remove());
  const kids: HTMLElement[] = [img];
  if (name) kids.push(el('p', 'fail-name', name));
  if (opts.title) kids.push(el('h1', 'fail-title', opts.title));
  kids.push(el('p', 'fail-msg', msg));
  if (opts.hint) kids.push(el('p', 'fail-hint', opts.hint));
  if (opts.reload) { const b = el('button', 'btn cta sm fail-reload', opts.reload) as HTMLButtonElement; b.type = 'button'; b.addEventListener('click', () => location.reload()); kids.push(b); }
  box?.replaceChildren(...kids);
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

