import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

const WIKI_SUMMARY_URL = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const WIKI_SECTIONS_URL = 'https://en.wikipedia.org/api/rest_v1/page/mobile-sections/';

export default async function handler(req, res) {
  const { id } = req.query;
  if (!id) return res.status(400).json({ error: 'id required' });

  // Check cache
  const { data: cached, error: cacheError } = await supabase
    .from('wiki_cache')
    .select('*')
    .eq('article_id', id)
    .single();

  if (!cacheError && cached) {
    return res.json({ ...cached, cached: true });
  }

  // Fetch from Wikipedia
  try {
    const [summaryRes, sectionsRes] = await Promise.allSettled([
      fetch(WIKI_SUMMARY_URL + encodeURIComponent(id)),
      fetch(WIKI_SECTIONS_URL + encodeURIComponent(id)),
    ]);

    let title = id, summary = '', content = '';

    if (summaryRes.status === 'fulfilled' && summaryRes.value.ok) {
      const d = await summaryRes.value.json();
      title   = d.title || id;
      summary = d.extract || '';
    }

    if (sectionsRes.status === 'fulfilled' && sectionsRes.value.ok) {
      const d = await sectionsRes.value.json();
      const lead = d.lead?.sections?.[0]?.text || '';
      const sections = (d.remaining?.sections || []).slice(0, 15).map(s =>
        `\n## ${s.line || ''}\n${(s.text || '').replace(/<[^>]+>/g, '').replace(/\[edit\]/g, '').trim()}`
      ).join('\n');
      content = (lead.replace(/<[^>]+>/g, '') + sections).trim() || summary;
    } else {
      content = summary;
    }

    const article = { 
      id: id.toLowerCase(), 
      article_id: id, 
      title, 
      content, 
      summary, 
      fetched_at: new Date().toISOString(), 
      source: 'wikipedia' 
    };

    // Save to cache
    await supabase.from('wiki_cache').upsert(article);

    return res.json({ ...article, cached: false });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
