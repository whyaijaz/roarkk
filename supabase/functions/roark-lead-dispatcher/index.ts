import {
  corsHeaders,
  createSupabaseAdmin,
  generateEmbedding768,
  getEdgeSecret,
  verifyEdgeAuth,
} from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createSupabaseAdmin();
    const auth = await verifyEdgeAuth(req, supabase);
    if (!auth.authorized) {
      return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? 'index_and_dispatch');

    if (action === 'semantic_search') {
      const query = String(body.query ?? '').trim();
      if (!query) {
        return Response.json({ error: 'Search query is required.' }, { status: 400, headers: corsHeaders });
      }
      const queryEmbedding = await generateEmbedding768(query);
      const { data, error } = await supabase.rpc('match_leads_semantic', {
        query_embedding: queryEmbedding,
        match_threshold: Number(body.threshold ?? 0.15),
        match_count: Number(body.limit ?? 8),
      });
      if (error) throw error;
      return Response.json({ matches: data ?? [], engine: 'supabase-pgvector' }, { headers: corsHeaders });
    }

    const leadId = String(body.lead_id ?? '');
    if (!leadId) {
      return Response.json({ error: 'lead_id is required.' }, { status: 400, headers: corsHeaders });
    }

    const { data: lead, error: leadErr } = await supabase
      .from('leads')
      .select('*')
      .eq('id', leadId)
      .maybeSingle();
    if (leadErr || !lead) {
      return Response.json({ error: 'Lead not found.' }, { status: 404, headers: corsHeaders });
    }

    const text = `${lead.name} ${lead.city} ${lead.source} ${lead.insurance_carrier} ${lead.roof_summary} ${lead.stage}`;
    const embedding = await generateEmbedding768(text);

    await supabase.from('leads').update({ embedding }).eq('id', lead.id);
    await supabase.from('lead_knowledge_chunks').insert({
      lead_id: lead.id,
      chunk_type: 'roof_summary',
      content: text,
      embedding,
      metadata: { stage: lead.stage, job_value: lead.job_value, city: lead.city },
    });

    // Edge Secrets integration dispatch check (secrets never leave Edge runtime)
    const configuredConnectors = [
      getEdgeSecret('ACCULYNX_API_KEY') ? 'AccuLynx' : null,
      getEdgeSecret('JOBNIMBUS_API_KEY') ? 'JobNimbus' : null,
      getEdgeSecret('EAGLEVIEW_API_KEY') ? 'EagleView' : null,
    ].filter(Boolean);

    const { data: jobId, error: jobErr } = await supabase.rpc('enqueue_recovery_job', {
      p_job_type: 'ai_lead_outreach',
      p_payload: {
        lead_id: lead.id,
        name: lead.name,
        city: lead.city,
        job_value: lead.job_value,
        connectors: configuredConnectors,
      },
      p_delay_seconds: 0,
    });
    if (jobErr) throw jobErr;

    return Response.json(
      { ok: true, leadId: lead.id, jobId, connectors: configuredConnectors },
      { headers: corsHeaders },
    );
  } catch (err) {
    console.error('roark-lead-dispatcher error:', err);
    return Response.json(
      { error: err instanceof Error ? err.message : 'Dispatcher failure' },
      { status: 500, headers: corsHeaders },
    );
  }
});
