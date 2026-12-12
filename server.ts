import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  appendThreadMessage,
  createBooking,
  createClientRecord,
  createLead,
  getBootstrapState,
  markThreadRead,
  removeTeamMember,
  bulkUpdateBookings,
  toggleIntegration,
  triggerAiFollowup,
  updateBillingSettings,
  updateBooking,
  updateLeadStage,
  updateProfileSettings,
  upsertTeamMember,
} from './src/server/store.ts';
import { PIPELINE_STAGES, type PipelineStage } from './src/types/roark.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/bootstrap', async (_req, res) => {
    try {
      const state = await getBootstrapState();
      res.json(state);
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Failed to load workspace data' });
    }
  });

  app.post('/api/leads', async (req, res) => {
    try {
      const { name, phone, email, address, city, jobValue, roarkScore, stage, source, roofSummary, insuranceCarrier, assignedRep } = req.body ?? {};
      if (!name || !address || !city) {
        res.status(400).json({ error: 'Name, address, and city are required.' });
        return;
      }
      const result = await createLead({
        name: String(name),
        phone: String(phone || '(972) 555-0100'),
        email: String(email || 'homeowner@example.com'),
        address: String(address),
        city: String(city),
        jobValue: Number(jobValue) || 22500,
        roarkScore: Math.min(100, Math.max(1, Number(roarkScore) || 82)),
        stage: PIPELINE_STAGES.includes(stage) ? stage : 'New',
        source: source || 'Storm Reactivation',
        roofSummary: String(roofSummary || 'Hail damage inspection requested'),
        insuranceCarrier: String(insuranceCarrier || 'State Farm'),
        speedToLeadSeconds: 11,
        assignedRep: String(assignedRep || 'Derek Cole'),
        avatarColor: '#3B82F6',
      });
      res.status(201).json(result);
    } catch (error) {
      console.error('Create lead error:', error);
      res.status(500).json({ error: 'Failed to create lead' });
    }
  });

  app.patch('/api/leads/:id', async (req, res) => {
    try {
      const stage = req.body?.stage as PipelineStage;
      if (!PIPELINE_STAGES.includes(stage)) {
        res.status(400).json({ error: 'Invalid pipeline stage' });
        return;
      }
      const state = await updateLeadStage(req.params.id, stage);
      res.json(state);
    } catch (error) {
      console.error('Update lead stage error:', error);
      res.status(500).json({ error: 'Failed to update lead stage' });
    }
  });

  app.post('/api/clients', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.name || !body.propertyAddress) {
        res.status(400).json({ error: 'Client name and property address are required.' });
        return;
      }
      const state = await createClientRecord({
        name: String(body.name),
        propertyAddress: String(body.propertyAddress),
        city: String(body.city || 'Plano, TX'),
        phone: String(body.phone || '(972) 555-0122'),
        email: String(body.email || 'client@example.com'),
        roofType: String(body.roofType || 'Architectural Asphalt Shingle'),
        roofAgeYears: Number(body.roofAgeYears) || 14,
        squareFootage: Number(body.squareFootage) || 3000,
        lifetimeValue: Number(body.lifetimeValue) || 24000,
        claimStatus: body.claimStatus || 'Inspection Scheduled',
        carrier: String(body.carrier || 'State Farm'),
        lastServiceDate: String(body.lastServiceDate || '2026-12-12'),
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Create client error:', error);
      res.status(500).json({ error: 'Failed to create client' });
    }
  });

  app.post('/api/bookings', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.homeownerName || !body.address || !body.date) {
        res.status(400).json({ error: 'Homeowner, address, and date are required.' });
        return;
      }
      const state = await createBooking({
        homeownerName: String(body.homeownerName),
        address: String(body.address),
        city: String(body.city || 'Plano, TX'),
        date: String(body.date),
        timeSlot: String(body.timeSlot || '10:00 AM - 11:00 AM'),
        inspectorName: String(body.inspectorName || 'Derek Cole'),
        inspectionType: body.inspectionType || 'Hail Claim Audit',
        estimatedValue: Number(body.estimatedValue) || 25000,
        status: 'Confirmed',
        notes: String(body.notes || ''),
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Create booking error:', error);
      res.status(500).json({ error: 'Failed to create booking' });
    }
  });

  app.patch('/api/bookings/bulk', async (req, res) => {
    try {
      const { ids, status, inspectorName } = req.body ?? {};
      if (!Array.isArray(ids) || ids.length === 0) {
        res.status(400).json({ error: 'Booking ids are required.' });
        return;
      }
      const state = await bulkUpdateBookings(ids.map(String), { status, inspectorName });
      res.json(state);
    } catch (error) {
      console.error('Bulk update bookings error:', error);
      res.status(500).json({ error: 'Failed to bulk update bookings' });
    }
  });

  app.patch('/api/bookings/:id', async (req, res) => {
    try {
      const { status, date, timeSlot, inspectorName, notes } = req.body ?? {};
      const state = await updateBooking(req.params.id, {
        status,
        date,
        timeSlot,
        inspectorName,
        notes,
      });
      res.json(state);
    } catch (error) {
      console.error('Update booking error:', error);
      res.status(500).json({ error: 'Failed to update booking' });
    }
  });

  app.post('/api/threads/:id/messages', async (req, res) => {
    try {
      const body = String(req.body?.body ?? '').trim();
      const channel = req.body?.channel || 'SMS';
      if (!body) {
        res.status(400).json({ error: 'Message body is required.' });
        return;
      }
      const state = await appendThreadMessage(req.params.id, body, channel);
      res.json(state);
    } catch (error) {
      console.error('Append message error:', error);
      res.status(500).json({ error: 'Failed to send message' });
    }
  });

  app.post('/api/threads/:id/read', async (req, res) => {
    try {
      const state = await markThreadRead(req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Mark thread read error:', error);
      res.status(500).json({ error: 'Failed to mark thread read' });
    }
  });

  app.post('/api/ai/trigger-followup', async (_req, res) => {
    try {
      const state = await triggerAiFollowup();
      res.json(state);
    } catch (error) {
      console.error('AI trigger error:', error);
      res.status(500).json({ error: 'Failed to run AI follow-up' });
    }
  });

  app.patch('/api/settings/profile', async (req, res) => {
    try {
      const state = await updateProfileSettings(req.body ?? {});
      res.json(state);
    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  app.patch('/api/settings/integrations/:id', async (req, res) => {
    try {
      const state = await toggleIntegration(req.params.id, Boolean(req.body?.connected));
      res.json(state);
    } catch (error) {
      console.error('Toggle integration error:', error);
      res.status(500).json({ error: 'Failed to update integration' });
    }
  });

  app.post('/api/settings/team', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.name || !body.email) {
        res.status(400).json({ error: 'Team member name and email are required.' });
        return;
      }
      const state = await upsertTeamMember({
        id: body.id,
        name: String(body.name),
        email: String(body.email),
        role: body.role || 'Inspection',
        territory: String(body.territory || 'DFW Metroplex'),
        activeJobs: Number(body.activeJobs) || 0,
        closeRate: Number(body.closeRate) || 65,
        status: body.status || 'Active',
      });
      res.json(state);
    } catch (error) {
      console.error('Upsert team error:', error);
      res.status(500).json({ error: 'Failed to save team member' });
    }
  });

  app.delete('/api/settings/team/:id', async (req, res) => {
    try {
      const state = await removeTeamMember(req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Delete team error:', error);
      res.status(500).json({ error: 'Failed to remove team member' });
    }
  });

  app.patch('/api/settings/billing', async (req, res) => {
    try {
      const state = await updateBillingSettings(req.body ?? {});
      res.json(state);
    } catch (error) {
      console.error('Update billing error:', error);
      res.status(500).json({ error: 'Failed to update billing' });
    }
  });

  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Roark server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
