import { useEffect, useState } from 'react';
import { fetchAdminCameras, fetchStreamUrl } from '../services/api';

const KEY = 'densityai-admin';
// Kept for this browser tab only, so closing the tab logs out.
const readSaved = () => {
  try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; }
};
const save = (pw) => {
  try { pw ? sessionStorage.setItem(KEY, pw) : sessionStorage.removeItem(KEY); } catch { /* private mode */ }
};

const errorText = (err) => {
  if (err.status === 401) return 'Wrong password.';
  if (err.status === 404) return 'Admin is off on the Jetson. Set ADMIN_PASSWORD in /etc/densityai.env and restart the service.';
  return "Can't reach the backend.";
};

// Admin login plus the camera list (refreshed every 5 s, so a preview appears when the pipeline starts).
export function useAdmin() {
  const [password, setPassword] = useState(readSaved);
  const [cameras, setCameras] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!password) return undefined;
    let cancelled = false;
    const load = () => fetchAdminCameras(password).then(
      (list) => { if (!cancelled) { setCameras(list); setError(''); } },
      (err) => {
        if (cancelled) return;
        setError(errorText(err));
        if (err.status === 401 || err.status === 404) { save(''); setPassword(''); }
      },
    );
    load();
    const id = setInterval(load, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, [password]);

  const login = (pw) => { setError(''); save(pw); setPassword(pw); };
  const logout = () => { save(''); setPassword(''); setCameras(null); };
  return { password, cameras, error, login, logout };
}

// One camera's live video (MJPEG, every frame the pipeline annotates). Returns the stream URL for
// an <img> (or null) and an onError handler that reconnects after a second.
export function useCameraStream(cameraId, password, enabled) {
  const [src, setSrc] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) { setSrc(null); return undefined; }
    let cancelled = false;
    let timer;
    fetchStreamUrl(cameraId, password).then(
      (url) => { if (!cancelled) setSrc(url); },
      () => { if (!cancelled) timer = setTimeout(() => setAttempt((a) => a + 1), 2000); },
    );
    return () => { cancelled = true; clearTimeout(timer); };
  }, [cameraId, password, enabled, attempt]);

  const onError = () => {
    setSrc(null);
    setTimeout(() => setAttempt((a) => a + 1), 1000);
  };
  return { src, onError };
}
