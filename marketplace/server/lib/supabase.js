// Cliente Supabase (service role) — usado apenas no servidor.
// Fica null quando o Supabase nao esta configurado (modo local com arquivo JSON).
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

export const supabase = config.supabase.enabled
  ? createClient(config.supabase.url, config.supabase.serviceKey, {
      auth: { persistSession: false },
    })
  : null;
