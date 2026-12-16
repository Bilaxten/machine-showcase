/** DOM and URL helpers shared by the app modules. */
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
export const pad2 = (n: number) => String(n).padStart(2, '0');

/** The URL state: #hotspot=<id>&explode=60&tour=3&lang=tr */
export const readHash = () => new URLSearchParams(location.hash.replace(/^#/, ''));

export type Mode = 'intro' | 'free' | 'tour';
export const modeOf = () => document.body.dataset.mode as Mode;

/** Elements the app modules read and write (looked up once). */
export function getEls() {
  return {
    body: document.body,
    header: $('top'),
    controls: $('controls'),
    tourEl: $('tour'),
    introBody: document.querySelector<HTMLElement>('.intro-body')!,
    partsPanel: $('parts-panel'),
    slider: $<HTMLInputElement>('explode'),
    sliderOut: $('explode-out'),
    btnMotion: $('btn-motion'),
    btnView: $('btn-view'),
    btnAirflow: $('btn-airflow'),
    btnReset: $('btn-reset'),
    btnTour: $('btn-tour'),
    btnHelp: $('btn-help'),
    btnExplode: $('btn-explode'),
  };
}
export type Els = ReturnType<typeof getEls>;
