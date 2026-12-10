import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Reference environment from the published kits: media queries default to no match.
window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
globalThis.DOMMatrixReadOnly ||= class { constructor() { this.m22 = 1; } };
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});
SVGElement.prototype.getBBox ||= () => ({ x: 0, y: 0, width: 120, height: 50 });
SVGElement.prototype.getComputedTextLength ||= () => 100;
Element.prototype.scrollTo ||= function scrollTo() {};
Element.prototype.scrollIntoView ||= vi.fn();
Element.prototype.setPointerCapture ||= vi.fn();
window.scrollTo = () => {};
