import { useState, useEffect } from 'react';

const SESSION_KEY = 'bwsid_session_id';

export function useLocalSession() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const id = localStorage.getItem(SESSION_KEY);
    if (id) {
      setSessionId(id);
    }
    setIsLoaded(true);
  }, []);

  const saveSession = (id: string) => {
    localStorage.setItem(SESSION_KEY, id);
    setSessionId(id);
  };

  const clearSession = () => {
    localStorage.removeItem(SESSION_KEY);
    setSessionId(null);
  };

  return { sessionId, saveSession, clearSession, isLoaded };
}
