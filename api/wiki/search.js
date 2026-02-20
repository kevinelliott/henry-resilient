import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

export default async function handler(req, res) {
  const { q, limit = 20 } = req.query;
  if (!q) return res.json({ results: [] });

  // Search local cache first
  const { data, error } = await supabase
    .from('wiki_cache')
    .select('*')
    .textSearch('fts_content', q)
    .limit(parseInt(limit));

  if (!error && data && data.length > 0) {
    return res.json({ results: data, count: data.length, source: 'cache' });
  }

  // Fallback: Wikipedia API
  try {
    const wikiRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&origin=*&srlimit=${limit}`);
    const wikiData = await wikiRes.json();
    const items = wikiData.query?.search || [];
    
    return res.json({ 
      results: items.map(r => ({
        article_id: r.title.replace(/ /g, '_'),
        title: r.title,
        snippet: r.snippet
      })),
      count: items.length,
      source: 'wikipedia'
    });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
