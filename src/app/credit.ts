import type { App } from './context';
import { $ } from './dom';

/**
 * The model credit (CC BY needs it visible) is one small line in the corner of every view, not under the title: bottom right
 * on desktop and tablet (src/style.css), at the foot of the sheet's Info tab on a phone, and in the About modal. The text is
 * filled by src/app/text.ts from product.json `credit`.
 */
export function installCredit(app: App) {
  const credit = $('credit');
  const info = $('info-pane');
  const phoneMq = window.matchMedia('(max-width: 720px)');
  const isEmbed = document.documentElement.dataset.embed === '1'; // an embed keeps the credit in its corner
  const mq = { get matches() { return phoneMq.matches && !isEmbed; }, addEventListener: (t: 'change', f: () => void) => phoneMq.addEventListener(t, f) };
  const place = () => {
    if (document.documentElement.dataset.embed === '1') return;
    if (mq.matches) info.append(credit);
    else if (credit.parentElement !== document.body) document.body.insertBefore(credit, $('stage').nextSibling);
  };
  mq.addEventListener('change', place);
  place();
  void app;
}
