/*
 * A 2D canvas, enough of one for sky.js.
 *
 * Not a renderer and not trying to be: it records nothing and draws nothing.
 * What it does do is answer every call sky.js makes with something of the
 * right shape, so the module can be imported, built and stepped outside a
 * browser. A missing method here surfaces as a TypeError in the check, which
 * is exactly the failure that a stubbed-out sky module used to hide.
 *
 * getImageData hands back an opaque mid grey rather than zeroes, because the
 * dome reads its own gradient strip back to warp it, and an all-zero read
 * would make every latitude the same colour and quietly defeat the assertions
 * about the gradient having a shape.
 */
export function installCanvas2D() {
  const gradient = () => ({ addColorStop() {} });

  const ctx = (w, h) => ({
    canvas: { width: w, height: h },
    globalAlpha: 1, fillStyle: '#000',
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    fillRect() {}, fill() {}, beginPath() {}, arc() {},
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    putImageData() {},
    createImageData: (iw, ih) => ({
      width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4)
    }),
    getImageData(x, y, iw, ih) {
      const data = new Uint8ClampedArray(iw * ih * 4);
      // A ramp rather than a constant, so a check can tell top from bottom.
      for (let i = 0; i < iw * ih; i++) {
        const v = 20 + Math.round(215 * (1 - (i % ih) / Math.max(1, ih - 1)));
        data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
      }
      return { width: iw, height: ih, data };
    }
  });

  globalThis.document = globalThis.document || {};
  const prev = globalThis.document.createElement;
  globalThis.document.createElement = (tag) => {
    if (tag !== 'canvas') return prev ? prev(tag) : { style: {} };
    const el = { width: 300, height: 150, style: {} };
    el.getContext = () => ctx(el.width, el.height);
    return el;
  };
}
