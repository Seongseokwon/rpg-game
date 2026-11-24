import { handleSave } from './handler.mjs';

Deno.serve(request => handleSave(request, {
  url: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  allowedOrigin: Deno.env.get('GAME_ALLOWED_ORIGIN'),
}));
