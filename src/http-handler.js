import { DEFAULT_TIME, DEFAULT_TIME_ZONE } from './calendar.js';

export const ROUTE_PREFIX = '/dsh-cn-workday-schedule';
const MAX_JSON_BODY_BYTES = 64 * 1024;

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  });
  res.end(JSON.stringify(payload));
}

export function isSameOriginMutation(req) {
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] ?? '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const origin = req?.headers?.origin;
  if (!origin || origin === 'dsh-app://app') return true;
  const host = req?.headers?.host;
  if (!host) return false;
  try {
    const parsed = new URL(String(origin));
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      && parsed.host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        reject(new Error('Request body exceeds 64 KiB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON request body.'));
      }
    });
    req.on('error', reject);
  });
}

function hostRejection(getConnection, req, peer) {
  try {
    // DSH 0.4 authenticates required routes before dispatch. Older hosts pass only req and res.
    if (peer !== undefined) return peer?.signal?.aborted === false ? undefined : 401;
    const connection = getConnection?.();
    if (typeof connection?.requestRejection !== 'function') return 503;
    const rejection = connection.requestRejection(req);
    if (rejection === undefined) return;
    if (Number.isInteger(rejection) && rejection >= 400 && rejection <= 599) return rejection;
  } catch {
    // Authentication failures must not reach the scheduler.
  }
  return 503;
}

export function createHostHandler(service, getConnection) {
  return async (req, res, peer) => {
    const rejection = hostRejection(getConnection, req, peer);
    if (rejection !== undefined) {
      const error = rejection === 503
        ? 'DSH host authentication is unavailable.'
        : 'Request rejected by DSH host authentication.';
      sendJson(res, rejection, { ok: false, error });
      return;
    }

    const method = String(req?.method ?? 'GET').toUpperCase();
    const url = new URL(String(req?.url ?? '/'), 'http://localhost');
    const subPath = url.pathname.startsWith(ROUTE_PREFIX)
      ? url.pathname.slice(ROUTE_PREFIX.length) || '/'
      : url.pathname;

    try {
      if (method === 'GET' && subPath === '/status') {
        const date = url.searchParams.get('date') || null;
        sendJson(res, 200, await service.getStatus({
          date,
          panel: url.searchParams.get('view') === 'panel',
          waitForCalendar: url.searchParams.get('waitForCalendar') === '1',
        }));
        return;
      }

      if (method === 'GET' && subPath === '/preview') {
        const mode = url.searchParams.get('mode') || 'workweek_last_day';
        const time = url.searchParams.get('time') || DEFAULT_TIME;
        const timeZone = url.searchParams.get('timeZone') || DEFAULT_TIME_ZONE;
        const date = url.searchParams.get('date') || null;
        const count = Number(url.searchParams.get('count') || 6);
        sendJson(res, 200, service.preview({ mode, time, timeZone, date, count, panel: url.searchParams.get('view') === 'panel' }));
        return;
      }

      if (method === 'POST') {
        if (!isSameOriginMutation(req)) {
          sendJson(res, 403, { ok: false, error: 'Cross-origin request refused.' });
          return;
        }
        const body = await readJsonBody(req);

        if (subPath === '/bind') {
          const result = await service.bindTask(body.taskId, body.rule ?? body);
          sendJson(res, result.ok ? 200 : 404, result);
          return;
        }
        if (subPath === '/unbind') {
          const result = await service.unbindTask(body.taskId);
          sendJson(res, 200, result);
          return;
        }
        if (subPath === '/sync') {
          const result = await service.syncNow('ui_manual');
          sendJson(res, 200, result);
          return;
        }
        if (subPath === '/refresh-holidays') {
          const years = Array.isArray(body.years) ? body.years : (body.year ? [body.year] : []);
          const result = await service.refreshHolidays(years);
          sendJson(res, 200, result);
          return;
        }
        if (subPath === '/settings') {
          if (body.autoFetchHolidays !== undefined) {
            const result = await service.setAutoFetchHolidays(body.autoFetchHolidays);
            sendJson(res, 200, result);
            return;
          }
          sendJson(res, 400, { ok: false, error: 'No recognized settings field provided.' });
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: `Unknown route: ${method} ${subPath}` });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: String(err?.message ?? err) });
    }
  };
}
