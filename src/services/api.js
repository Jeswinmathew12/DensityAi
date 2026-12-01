// Talks to the FastAPI backend in backend/. Components never import this directly;
// useOccupancyData is the only consumer.

// REACT_APP_API_URL wins if set (meant for the dev server). A production build (served by the
// backend itself) talks to whatever address it was loaded from, so it works from any device and
// network. The dev server defaults to the local backend.
export const API_URL =
  process.env.REACT_APP_API_URL ||
  (process.env.NODE_ENV === 'production' ? window.location.origin : 'http://localhost:8000');
const WS_URL = API_URL.replace(/^http/, 'ws');

// A production build with a fixed address baked in breaks as soon as the Jetson changes networks.
if (process.env.NODE_ENV === 'production' && process.env.REACT_APP_API_URL) {
  let sameOrigin = false;
  try {
    sameOrigin = new URL(API_URL).origin === window.location.origin;
  } catch {}
  if (!sameOrigin) {
    console.warn(
      `This dashboard was built with REACT_APP_API_URL=${API_URL} but opened at ` +
        `${window.location.origin}, so it may not reach the backend. ` +
        'Rebuild it on the Jetson with: rm -rf build && npm run serve'
    );
  }
}

// Trends, traffic, stats and insights built from stored samples. Same shapes as the mock
// generators, with null wherever there is no data.
export async function fetchHistory() {
  const res = await fetch(`${API_URL}/api/history`);
  if (!res.ok) throw new Error(`GET /api/history failed: ${res.status}`);
  return res.json();
}

// Opens /ws/live and keeps it open, retrying with backoff (1s, 2s, 4s ... capped at 10s).
// onStatus gets 'open' or 'offline'. Returns a function that closes it for good.
export function openLiveSocket({ onMessage, onStatus }) {
  let ws;
  let timer;
  let retries = 0;
  let closed = false;

  const connect = () => {
    ws = new WebSocket(`${WS_URL}/ws/live`);
    ws.onopen = () => {
      retries = 0;
      onStatus('open');
    };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      if (closed) return;
      onStatus('offline');
      timer = setTimeout(connect, Math.min(10000, 1000 * 2 ** retries++));
    };
  };

  connect();
  return () => {
    closed = true;
    clearTimeout(timer);
    ws.close();
  };
}

// Admin (camera preview). The password goes in a header on every request; nothing is cached.
// Errors carry the HTTP status: 401 = wrong password, 404 = admin is off on the backend.
async function adminFetch(path, password, method = 'GET') {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'X-Admin-Password': password },
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = new Error(`${method} ${path} failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

// [{ id, zoneId, preview }] for every camera in backend/zones.json. Also the login check.
export async function fetchAdminCameras(password) {
  return (await adminFetch('/api/admin/cameras', password)).json();
}

// The camera's newest annotated frame as a JPEG Blob.
export async function fetchPreviewFrame(cameraId, password) {
  return (await adminFetch(`/api/admin/preview/${encodeURIComponent(cameraId)}`, password)).blob();
}

// Address of the camera's live MJPEG stream, for an <img>. An <img> can't send the password
// header, so this first trades the password for a one-time ticket that expires in 30 s.
export async function fetchStreamUrl(cameraId, password) {
  const id = encodeURIComponent(cameraId);
  const { ticket } = await (await adminFetch(`/api/admin/stream-ticket/${id}`, password, 'POST')).json();
  return `${API_URL}/api/admin/stream/${id}?ticket=${encodeURIComponent(ticket)}`;
}
