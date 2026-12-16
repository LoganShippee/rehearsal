// Loading a script or style sheet the first time a tool needs it, for every page (the app, the student
// page, the embeds). Big parts few teachers open (PDF.js, Scan & fix, worksheets, Band Scales printing)
// load on first use instead of at every start, which keeps opening Rehearsal quick on school laptops.
// They're still in sw.js, so they work offline.
// Each file loads once: asking again gets the same promise. A file the page already has in a <script> or
// <link> tag is not loaded a second time, because loading a script twice throws (its top-level consts
// already exist); a tag like sight.js?v=15 counts as sight.js. A file that fails can be asked for again
// later, say once the laptop is back online.
const LAZY_LOADS = {};
function loadOnce(src) {
  if (LAZY_LOADS[src]) return LAZY_LOADS[src];
  const css = /\.css(\?|$)/.test(src), bare = s => (s || '').split('?')[0];
  const tags = document.querySelectorAll(css ? 'link[rel="stylesheet"]' : 'script[src]');
  if ([...tags].some(t => bare(t.getAttribute(css ? 'href' : 'src')) === bare(src))) return (LAZY_LOADS[src] = Promise.resolve());
  return (LAZY_LOADS[src] = new Promise((res, rej) => {
    const node = document.createElement(css ? 'link' : 'script');
    if (css) { node.rel = 'stylesheet'; node.href = src; } else node.src = src;   // loadInOrder keeps the order; nothing waits behind a big file
    node.onload = () => res();
    node.onerror = () => { delete LAZY_LOADS[src]; node.remove(); rej(new Error(`Couldn't load ${src}`)); };
    document.head.appendChild(node);
  }));
}
// Files load in the order given (later ones may use earlier ones' globals).
async function loadInOrder(srcs) { for (const s of srcs) await loadOnce(s); }
