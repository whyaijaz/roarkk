import { corsHeaders, createSupabaseAdmin, verifyEdgeAuth } from '../_shared/supabaseAdmin.ts';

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

    const todayIso = new Date().toISOString().slice(0, 10);

    const [{ data: leads }, { data: bookings }, { data: ledger }] = await Promise.all([
      supabase.from('leads').select('id, stage, name, city'),
      supabase.from('bookings').select('id, date, status').eq('date', todayIso),
      supabase.from('revenue_ledger').select('job_value, booked_date').eq('booked_date', todayIso),
    ]);

    const recoveredToday = (ledger ?? []).reduce(
      (sum, row) => sum + Number(row.job_value ?? 0),
      0,
    );

    const dayLabel = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
    });

    await supabase.from('daily_metrics').upsert({
      date: todayIso,
      day: dayLabel,
      current_month: recoveredToday,
      last_month: 0,
      leads_handled: (leads ?? []).length,
      inspections_booked: (bookings ?? []).length,
    });

    let queuedSweeps = 0;
    const staleCandidates = (leads ?? [])
      .filter((l) => l.stage === 'New' || l.stage === 'AI Outbound')
      .slice(0, 5);

    for (const lead of staleCandidates) {
      await supabase.rpc('enqueue_recovery_job', {
        p_job_type: 'ai_followup_sweep',
        p_payload: { lead_id: lead.id, stage: lead.stage, source: 'cron_rollup' },
        p_delay_seconds: 0,
      });
      queuedSweeps += 1;
    }

    return Response.json(
      {
        ok: true,
        date: todayIso,
        recoveredToday,
        leadsTracked: (leads ?? []).length,
        queuedSweeps,
      },
      { headers: corsHeaders },
    );
  } catch (err) {
    console.error('roark-cron-rollup error:', err);
    return Response.json(
      { error: err instanceof Error ? err.message : 'Cron rollup failure' },
      { status: 500, headers: corsHeaders },
    );
  }
});
