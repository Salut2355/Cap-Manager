export async function onRequestGet(): Promise<Response> {
  const current = new Date();
  return new Response(
    JSON.stringify({
      epochMs: current.getTime(),
      nowIso: current.toISOString(),
      timeZone: 'Africa/Abidjan',
      locale: 'fr-CI',
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
