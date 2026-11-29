import { useEffect, useState } from 'react';

type ApiStatus = 'checking' | 'ok' | 'unreachable';

export default function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    fetch('/api/health')
      .then((res) => setApiStatus(res.ok ? 'ok' : 'unreachable'))
      .catch(() => setApiStatus('unreachable'));
  }, []);

  return (
    <main>
      <h1>Agent Workspace</h1>
      <p>API: {apiStatus}</p>
    </main>
  );
}
