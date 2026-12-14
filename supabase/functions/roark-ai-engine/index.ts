import {
  callGeminiJson,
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
    const action = String(body.action ?? 'draft_reply');

    if (action === 'draft_reply') {
      const threadId = String(body.thread_id ?? '');
      const channel = String(body.channel ?? 'SMS');
      if (!threadId) {
        return Response.json({ error: 'thread_id is required.' }, { status: 400, headers: corsHeaders });
      }

      const { data: thread, error } = await supabase
        .from('unibox_threads')
        .select('*')
        .eq('id', threadId)
        .maybeSingle();

      if (error || !thread) {
        return Response.json({ error: 'Thread not found.' }, { status: 404, headers: corsHeaders });
      }

      const queryEmbedding = await generateEmbedding768(
        `${thread.lead_name} ${thread.city} ${thread.ai_summary} ${thread.stage}`,
      );
      const { data: similarDeals } = await supabase.rpc('match_leads_semantic', {
        query_embedding: queryEmbedding,
        match_threshold: 0.2,
        match_count: 3,
      });

      const recentMessages = Array.isArray(thread.messages)
        ? thread.messages.slice(-5).map((m: Record<string, unknown>) => `${m.sender}: ${m.body}`).join('\n')
        : '';

      const aiResult = await callGeminiJson<{
        draft: string;
        rationale: string;
        suggestedSlot: string;
      }>(
        `Homeowner: ${thread.lead_name} (${thread.city})
Stage: ${thread.stage}, Job Value: $${thread.job_value}
Channel: ${channel}
Summary: ${thread.ai_summary}
Recent transcript:\n${recentMessages}
Similar recovered jobs:\n${JSON.stringify(similarDeals ?? [])}`,
        'You are Roark, a senior roofing revenue recovery coordinator. Draft a concise, high-converting, polite reply tailored to the channel (SMS <= 320 chars or crisp Email) that moves the homeowner toward scheduling a roof inspection or signing the estimate. Never invent fake credentials or discounts.',
        {
          type: 'OBJECT',
          properties: {
            draft: { type: 'STRING' },
            rationale: { type: 'STRING' },
            suggestedSlot: { type: 'STRING' },
          },
          required: ['draft', 'rationale', 'suggestedSlot'],
        },
      );

      return Response.json(
        {
          ok: true,
          ...aiResult,
          similarDeals: similarDeals ?? [],
          engine: 'supabase-edge-gemini',
        },
        { headers: corsHeaders },
      );
    }

    if (action === 'score_lead') {
      const leadId = String(body.lead_id ?? '');
      const { data: lead, error } = await supabase
        .from('leads')
        .select('*')
        .eq('id', leadId)
        .maybeSingle();

      if (error || !lead) {
        return Response.json({ error: 'Lead not found.' }, { status: 404, headers: corsHeaders });
      }

      const scored = await callGeminiJson<{
        roarkScore: number;
        recommendedChannel: 'Voice AI' | 'SMS' | 'Email';
        briefing: string;
      }>(
        `Lead: ${lead.name}, City: ${lead.city}, Value: $${lead.job_value}, Source: ${lead.source}, Carrier: ${lead.insurance_carrier}, Summary: ${lead.roof_summary}`,
        'Score this roofing lead from 1 to 100 based on storm claim viability, job value, and urgency, and recommend the best outreach channel.',
        {
          type: 'OBJECT',
          properties: {
            roarkScore: { type: 'INTEGER' },
            recommendedChannel: { type: 'STRING' },
            briefing: { type: 'STRING' },
          },
          required: ['roarkScore', 'recommendedChannel', 'briefing'],
        },
      );

      const safeScore = Math.min(100, Math.max(1, Number(scored.roarkScore || lead.roark_score)));
      await supabase
        .from('leads')
        .update({ roark_score: safeScore, last_touch: 'Just now' })
        .eq('id', lead.id);

      return Response.json({ ok: true, leadId: lead.id, ...scored, roarkScore: safeScore }, { headers: corsHeaders });
    }

    if (action === 'ai_followup') {
      const { data: candidates } = await supabase
        .from('leads')
        .select('*')
        .in('stage', ['New', 'AI Outbound'])
        .order('roark_score', { ascending: false })
        .limit(1);

      const lead = candidates?.[0];
      if (!lead) {
        return Response.json({ ok: true, message: 'No eligible leads in queue.' }, { headers: corsHeaders });
      }

      const nextStage = lead.stage === 'New' ? 'AI Outbound' : 'Interested';
      const outreach = await callGeminiJson<{
        outreachMessage: string;
        activityHeadline: string;
      }>(
        `Lead: ${lead.name} in ${lead.city}, Roof notes: ${lead.roof_summary}, Carrier: ${lead.insurance_carrier}, Est. Value: $${lead.job_value}`,
        'Generate a short personalized roofing inspection reactivation message and a 1-line CRM activity summary.',
        {
          type: 'OBJECT',
          properties: {
            outreachMessage: { type: 'STRING' },
            activityHeadline: { type: 'STRING' },
          },
          required: ['outreachMessage', 'activityHeadline'],
        },
      );

      await supabase
        .from('leads')
        .update({
          stage: nextStage,
          roark_score: Math.min(99, Number(lead.roark_score ?? 78) + 4),
          last_touch: 'Just now',
        })
        .eq('id', lead.id);

      const twilioSid = getEdgeSecret('TWILIO_ACCOUNT_SID');
      const twilioToken = getEdgeSecret('TWILIO_AUTH_TOKEN');
      const twilioFrom = getEdgeSecret('TWILIO_FROM_NUMBER');
      let smsDispatched = false;

      if (twilioSid && twilioToken && twilioFrom && lead.phone) {
        try {
          const authBasic = btoa(`${twilioSid}:${twilioToken}`);
          const smsRes = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${authBasic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                To: String(lead.phone),
                From: twilioFrom,
                Body: outreach.outreachMessage,
              }),
            },
          );
          smsDispatched = smsRes.ok;
        } catch {
          smsDispatched = false;
        }
      }

      await supabase.from('activity_events').insert({
        id: `act-${Date.now()}`,
        message: outreach.activityHeadline || `AI outbound dispatched for ${lead.name}`,
        city: String(lead.city ?? '').split(',')[0] || 'DFW',
        category: 'call',
        timestamp_label: 'Just now',
      });

      return Response.json(
        {
          ok: true,
          leadId: lead.id,
          nextStage,
          smsDispatched,
          outreachMessage: outreach.outreachMessage,
        },
        { headers: corsHeaders },
      );
    }

    if (action === 'storage_signed_url') {
      const storagePath = String(body.storage_path ?? '').trim();
      if (!storagePath || storagePath.includes('..')) {
        return Response.json({ error: 'Invalid storage path.' }, { status: 400, headers: corsHeaders });
      }
      const { data, error } = await supabase.storage
        .from('roof-documents')
        .createSignedUrl(storagePath, 3600);
      if (error || !data?.signedUrl) {
        return Response.json({ error: error?.message || 'Unable to sign document URL.' }, { status: 500, headers: corsHeaders });
      }
      return Response.json({ ok: true, signedUrl: data.signedUrl }, { headers: corsHeaders });
    }

    return Response.json({ error: 'Unsupported action.' }, { status: 400, headers: corsHeaders });
  } catch (err) {
    console.error('roark-ai-engine error:', err);
    return Response.json(
      { error: err instanceof Error ? err.message : 'AI engine failure' },
      { status: 500, headers: corsHeaders },
    );
  }
});
