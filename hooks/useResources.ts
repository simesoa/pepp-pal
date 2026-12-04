import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { FALLBACK_RESOURCES, type Resource } from '@/lib/resources';

/** Caller's campus + national resources. The server resolves the school from the caller's own row. */
export function useResources() {
  const [resources, setResources] = useState<Resource[] | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_my_resources');
    if (error || !Array.isArray(data)) {
      // Never leave someone in distress with an empty screen.
      setResources(FALLBACK_RESOURCES);
      setOffline(true);
      return;
    }
    setOffline(false);
    setResources(data as Resource[]);
  }, []);

  useEffect(() => { load(); }, [load]);

  return { resources, loading: resources === null, offline, reload: load };
}
