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
    const batchSize = Math.min(25, Math.max(1, Number(body.batchSize ?? 10)));

    const { data: queueMessages, error: readErr } = await supabase.rpc('read_recovery_jobs', {
      p_qty: batchSize,
      p_vt_seconds: 60,
    });
    if (readErr) throw readErr;

    const processed: Array<{ msgId: number; jobType: string; status: string }> = [];

    for (const item of queueMessages ?? []) {
      const msg = (item.message ?? {}) as {
        job_id?: string;
        job_type?: string;
        payload?: Record<string, unknown>;
      };
      const jobType = String(msg.job_type ?? 'unknown');
      const payload = msg.payload ?? {};

      try {
        if (jobType === 'ai_lead_outreach' || jobType === 'ai_followup_sweep') {
          const leadId = String(payload.lead_id ?? '');
          if (leadId) {
            const { data: lead } = await supabase
              .from('leads')
              .select('id, name, city, stage, roark_score')
              .eq('id', leadId)
              .maybeSingle();

            if (lead) {
              const nextStage = lead.stage === 'New' ? 'AI Outbound' : lead.stage;
              await supabase
                .from('leads')
                .update({
                  stage: nextStage,
                  roark_score: Math.min(99, Number(lead.roark_score ?? 75) + 3),
                  last_touch: 'Just now',
                })
                .eq('id', lead.id);

              await supabase.from('activity_events').insert({
                id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                message: `Queue worker dispatched ${jobType} for ${lead.name}`,
                city: String(lead.city ?? '').split(',')[0] || 'DFW',
                category: 'call',
                timestamp_label: 'Just now',
              });
            }
          }
        } else if (jobType === 'crm_integration_sync') {
          const integrationId = String(payload.integration_id ?? '');
          const secretByIntegration: Record<string, string | null> = {
            'int-acculynx': getEdgeSecret('ACCULYNX_API_KEY'),
            'int-jobnimbus': getEdgeSecret('JOBNIMBUS_API_KEY'),
            'int-eagleview': getEdgeSecret('EAGLEVIEW_API_KEY'),
          };
          const hasSecret = Boolean(secretByIntegration[integrationId]);
          if (integrationId) {
            await supabase
              .from('integrations')
              .update({
                last_sync: hasSecret ? 'Just now (Edge Verified)' : 'Just now',
              })
              .eq('id', integrationId);
          }
        } else if (jobType === 'document_index') {
          const fileName = String(payload.file_name ?? '');
          const category = String(payload.category ?? 'Inspection Photo');
          const leadId = payload.lead_id ? String(payload.lead_id) : null;
          if (fileName && leadId) {
            const docText = `${category}: ${fileName}`;
            const embedding = await generateEmbedding768(docText);
            await supabase.from('lead_knowledge_chunks').insert({
              lead_id: leadId,
              chunk_type: 'document',
              content: docText,
              embedding,
              metadata: payload,
            });
          }
        }

        await supabase.rpc('archive_recovery_job', {
          p_msg_id: item.msg_id,
          p_job_id: msg.job_id ?? null,
        });

        processed.push({
          msgId: Number(item.msg_id),
          jobType,
          status: 'completed',
        });
      } catch (jobErr) {
        await supabase.rpc('fail_recovery_job', {
          p_msg_id: item.msg_id,
          p_job_id: msg.job_id ?? null,
          p_error: jobErr instanceof Error ? jobErr.message : 'Worker job error',
        });
        processed.push({
          msgId: Number(item.msg_id),
          jobType,
          status: 'failed',
        });
      }
    }

    return Response.json(
      { ok: true, processedCount: processed.length, processed },
      { headers: corsHeaders },
    );
  } catch (err) {
    console.error('roark-queue-worker error:', err);
    return Response.json(
      { error: err instanceof Error ? err.message : 'Queue worker failure' },
      { status: 500, headers: corsHeaders },
    );
  }
});
