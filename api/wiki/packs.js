import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

const WIKI_PACKS = [
  { id: 'survival-core',  name: 'Survival Core',    articles: ['Water_purification','Fire_making','Wilderness_survival','Edible_plant','Navigation','Trapping','Knot','Distress_signal'], size_mb: 8 },
  { id: 'medical-core',   name: 'Medical Core',     articles: ['Wilderness_first_aid','Cardiopulmonary_resuscitation','Hypothermia','Heat_stroke','Burn','Bone_fracture','Sepsis','Poisoning','Dehydration','Triage'], size_mb: 12 },
  { id: 'comms-core',     name: 'Communications',   articles: ['Amateur_radio','Morse_code','Satellite_phone','Emergency_management'], size_mb: 5 },
  { id: 'hazards',        name: 'Natural Hazards',  articles: ['Earthquake_preparedness','Flood','Wildfire','Nuclear_fallout','Pandemic','Tsunami','Tornado','CBRN_defense'], size_mb: 10 },
  { id: 'infrastructure', name: 'Infrastructure',   articles: ['Off-the-grid','Solar_power','Water_storage','Sanitation','Food_preservation','Electric_generator'], size_mb: 8 },
];

export default async function handler(req, res) {
  if (req.method === 'GET') {
    // Get cached article list to show progress
    const { data: cachedArticles, error } = await supabase
      .from('wiki_cache')
      .select('article_id');

    const cachedSet = new Set((cachedArticles || []).map(r => r.article_id));

    const packs = WIKI_PACKS.map(p => ({
      ...p,
      downloaded: p.articles.filter(a => cachedSet.has(a)).length,
      total: p.articles.length,
    }));

    return res.json({ packs });
  }

  // POST to start "download" (trigger background fetch)
  // Note: Vercel functions have timeouts, so we can't do large background tasks easily
  // but we can start it.
  if (req.method === 'POST') {
    const { packId } = req.query;
    const pack = WIKI_PACKS.find(p => p.id === packId);
    if (!pack) return res.status(404).json({ error: 'Pack not found' });

    // In a real Vercel setup, we might use Inngest or a background worker
    // For now, we'll just acknowledge and maybe fetch one?
    // Actually, we'll just return the list and let the client trigger individual fetches
    // to avoid timeout issues.
    return res.json({ ok: true, message: `Pack metadata loaded. Client should fetch individual articles.`, articles: pack.articles });
  }

  return res.status(405).end();
}
