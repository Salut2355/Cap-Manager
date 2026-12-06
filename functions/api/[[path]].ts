interface PagesEnv {
  BACKEND_API_URL?: string;
}

interface PagesContext {
  request: Request;
  env?: PagesEnv;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const backendBase = (env?.BACKEND_API_URL || '').trim().replace(/\/+$/, '');

  if (!backendBase) {
    return new Response(
      JSON.stringify({
        error: 'BACKEND_API_URL non configurée sur Cloudflare Pages : mode local hors ligne actif.',
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  let targetUrl: URL;
  try {
    const incomingUrl = new URL(request.url);
    targetUrl = new URL(`${backendBase}${incomingUrl.pathname}${incomingUrl.search}`);
  } catch {
    return new Response(
      JSON.stringify({ error: 'URL cible BACKEND_API_URL invalide.' }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const forwardedHeaders = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      forwardedHeaders.set(key, value);
    }
  });

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardedHeaders,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    });
    responseHeaders.set('Cache-Control', 'no-store');

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch {
    return new Response(
      JSON.stringify({ error: 'Impossible de joindre le serveur principal de synchronisation.' }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
