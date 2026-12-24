/**
 * Starts a module worker, also from another site's address: the Mac app's page is served from this computer, and
 * browsers only start workers from the page's own address. A small worker of the page's own then imports the script.
 */
export function startModuleWorker(url: string): Worker {
  const { origin } = new URL(url);
  if (origin === self.location.origin || origin === 'null') return new Worker(url, { type: 'module' });
  const own = URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`], { type: 'text/javascript' }));
  // The address is only needed until the worker has loaded it, and goes away with the page.
  return new Worker(own, { type: 'module' });
}
