// Use the normal generation request path in UI tests while keeping all fetches
// in memory. Tests can still count and inspect the upload independently.
export function withGenerationRun(upload: (url: string, init: RequestInit) => Promise<Response>) {
  return (url: string, init: RequestInit) => {
    if (url !== '/api/generate/run') return upload(url, init);
    const { action } = JSON.parse(String(init.body));
    return Promise.resolve(Response.json(action === 'cancel' ? { status: 'cancelled', dispatch: 'committed' } : { status: 'ready' }));
  };
}
