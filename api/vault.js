import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const { data, error } = await supabase
      .from('vault')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ entries: data, count: data.length });
  }

  if (req.method === 'POST') {
    const { entries = [] } = req.body;
    
    // Upsert entries
    const { data, error } = await supabase
      .from('vault')
      .upsert(entries.map(e => ({
        id: e.id,
        title: e.title,
        cat: e.cat,
        priority: e.priority,
        body: e.body,
        tags: e.tags,
        source: e.source,
        created_at: e.created ? new Date(e.created).toISOString() : new Date().toISOString(),
        updated_at: e.updated ? new Date(e.updated).toISOString() : new Date().toISOString()
      })));

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ ok: true, count: entries.length });
  }

  return res.status(405).end();
}
