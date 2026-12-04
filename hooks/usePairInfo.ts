import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchPartnerCard, PartnerCard } from '@/lib/alias';
import { Pair } from '@/types';

export function usePairInfo(pairId: string | null) {
  const [pair, setPair] = useState<Pair | null>(null);
  const [card, setCard] = useState<PartnerCard | null>(null);

  const refreshCard = useCallback(() => {
    if (!pairId) return;
    fetchPartnerCard(pairId).then((c) => { if (c) setCard(c); });
  }, [pairId]);

  useEffect(() => {
    if (!pairId) return;

    supabase
      .from('pairs')
      .select('*')
      .eq('id', pairId)
      .single()
      .then(({ data }) => {
        if (data) setPair(data as Pair);
      });
    refreshCard();
  }, [pairId, refreshCard]);

  return { pair, card, refreshCard };
}
