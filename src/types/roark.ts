export type PipelineStage =
  | 'New'
  | 'AI Outbound'
  | 'Interested'
  | 'Booked'
  | 'Inspection'
  | 'Estimate Sent'
  | 'Closed';

export const PIPELINE_STAGES: PipelineStage[] = [
  'New',
  'AI Outbound',
  'Interested',
  'Booked',
  'Inspection',
  'Estimate Sent',
  'Closed',
];

export type LeadSource =
  | 'Storm Reactivation'
  | 'Aged CRM'
  | 'Insurance Claim'
  | 'Missed Call AI'
  | 'Google LSA'
  | 'Hail Outbound'
  | 'Commercial TPO';

export type LedgerStatus = 'Closed Won' | 'Estimate Sent' | 'Inspection Booked' | 'Supplement Pending';

export type TeamRole = 'Inspection' | 'Estimator' | 'Project Manager' | 'AI Ops Admin';

export type MessageChannel = 'SMS' | 'Voice AI' | 'Email';

export interface Lead {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  jobValue: number;
  roarkScore: number; // 1-100 likelihood to close
  stage: PipelineStage;
  source: LeadSource;
  roofSummary: string; // e.g., "Hail damage, 14-year-old shingle, insurance claim"
  insuranceCarrier: string;
  speedToLeadSeconds: number;
  assignedRep: string;
  avatarColor: string;
  lastTouch: string;
  createdAt: string;
}

export interface ClientRecord {
  id: string;
  name: string;
  propertyAddress: string;
  city: string;
  phone: string;
  email: string;
  roofType: string;
  roofAgeYears: number;
  squareFootage: number;
  lifetimeValue: number;
  claimStatus: 'Approved' | 'Supplementing' | 'Inspection Scheduled' | 'Completed';
  carrier: string;
  lastServiceDate: string;
}

export interface BookingRecord {
  id: string;
  leadId?: string;
  homeownerName: string;
  address: string;
  city: string;
  date: string; // YYYY-MM-DD
  timeSlot: string;
  inspectorName: string;
  inspectionType: 'Drone + Physical' | 'Hail Claim Audit' | 'Commercial Core Sample' | 'Emergency Tarp + Bid';
  estimatedValue: number;
  status: 'Confirmed' | 'En Route' | 'Completed' | 'Rescheduled';
  notes: string;
}

export interface UniboxMessage {
  id: string;
  sender: 'AI Agent' | 'Homeowner' | 'Rep';
  senderName: string;
  channel: MessageChannel;
  body: string;
  timestamp: string;
  durationSec?: number;
}

export interface UniboxThread {
  id: string;
  leadName: string;
  address: string;
  city: string;
  stage: PipelineStage;
  roarkScore: number;
  jobValue: number;
  channel: MessageChannel;
  unread: boolean;
  aiSummary: string;
  updatedAt: string;
  messages: UniboxMessage[];
}

export interface RevenueLedgerRow {
  id: string;
  leadId?: string;
  leadName: string;
  city: string;
  originalStatus: string; // e.g., "Dead 120 days"
  aiCallDate: string; // YYYY-MM-DD
  bookedDate: string; // YYYY-MM-DD
  jobValue: number;
  roarkFee: number;
  status: LedgerStatus;
  leadSource: LeadSource;
  roofNotes: string;
  isFeaturedRoi?: boolean;
}

export interface ActivityEvent {
  id: string;
  message: string;
  city: string;
  category: 'booked' | 'call' | 'estimate' | 'closed' | 'reactivated';
  timestampLabel: string;
  createdAt: string;
  valueDelta?: number;
}

export interface DailyRevenuePoint {
  day: string; // "Dec 01"
  date: string; // "2026-12-01"
  currentMonth: number;
  lastMonth: number;
  leadsHandled: number;
  inspectionsBooked: number;
}

export interface UserProfile {
  name: string;
  email: string;
  companyName: string;
  phone: string;
  roleTitle: string;
  avatarId: string;
  timezone: string;
  passwordLastChanged: string;
}

export interface IntegrationItem {
  id: string;
  name: string;
  category: string;
  description: string;
  connected: boolean;
  lastSync: string;
  syncedRecords: number;
  webhookUrl: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  territory: string;
  activeJobs: number;
  closeRate: number;
  status: 'Active' | 'In Field' | 'Invited';
}

export interface BillingState {
  planName: 'Growth AI' | 'Enterprise Recovery' | 'Scale Multi-Branch';
  monthlyPrice: number;
  billingCycle: 'Monthly' | 'Annual';
  planEndDate: string;
  status: 'Active' | 'Canceling at Period End';
  seatsUsed: number;
  seatsIncluded: number;
  cardLast4: string;
  cardBrand: string;
}

export type RoofDocumentCategory =
  | 'Inspection Photo'
  | 'Aerial Report'
  | 'Insurance Scope'
  | 'Estimate PDF';

export interface RoofDocumentRecord {
  id: string;
  clientId?: string;
  bookingId?: string;
  leadId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: RoofDocumentCategory;
  storageBucket: string;
  storagePath: string;
  uploadedBy: string;
  createdAt: string;
}

export interface RoarkDatabaseState {
  workspaceId?: string;
  isSeededSample?: boolean;
  leads: Lead[];
  clients: ClientRecord[];
  bookings: BookingRecord[];
  threads: UniboxThread[];
  ledger: RevenueLedgerRow[];
  activities: ActivityEvent[];
  dailyMetrics: DailyRevenuePoint[];
  profile: UserProfile;
  integrations: IntegrationItem[];
  team: TeamMember[];
  billing: BillingState;
  storageMode: 'supabase' | 'local-postgres-sync';
}
