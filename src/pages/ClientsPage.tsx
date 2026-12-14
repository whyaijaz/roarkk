import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileText,
  Home,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { roarkApi } from '../lib/api';
import type {
  ClientRecord,
  RoofDocumentCategory,
  RoofDocumentRecord,
} from '../types/roark';
import { formatCurrency } from '../utils/metrics';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/primitives';

interface ClientsPageProps {
  clients: ClientRecord[];
  onCreateClient: (payload: Omit<ClientRecord, 'id'>) => Promise<void>;
  onUpdateClient?: (clientId: string, updates: Partial<Omit<ClientRecord, 'id'>>) => Promise<void>;
  onDeleteClient?: (clientId: string) => Promise<void>;
}

const DOCUMENT_CATEGORIES: RoofDocumentCategory[] = [
  'Inspection Photo',
  'Aerial Report',
  'Insurance Scope',
  'Estimate PDF',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export function ClientsPage({
  clients,
  onCreateClient,
  onUpdateClient,
  onDeleteClient,
}: ClientsPageProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | ClientRecord['claimStatus']>('All');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) ?? null,
    [clients, selectedClientId],
  );
  const [editingClient, setEditingClient] = useState(false);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState(false);
  const [savingClient, setSavingClient] = useState(false);
  const [editClientForm, setEditClientForm] = useState<{
    name: string;
    roofType: string;
    claimStatus: ClientRecord['claimStatus'];
    carrier: string;
    lifetimeValue: string;
    phone: string;
    email: string;
  }>({
    name: '',
    roofType: '',
    claimStatus: 'Inspection Scheduled',
    carrier: '',
    lifetimeValue: '',
    phone: '',
    email: '',
  });
  const [clientDocs, setClientDocs] = useState<RoofDocumentRecord[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docCategory, setDocCategory] = useState<RoofDocumentCategory>('Inspection Photo');
  const [docError, setDocError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    propertyAddress: '',
    city: 'Plano, TX',
    phone: '',
    email: '',
    roofType: 'Class 4 Impact Architectural Shingle',
    roofAgeYears: '14',
    squareFootage: '3200',
    lifetimeValue: '28500',
    carrier: 'State Farm',
  });

  useEffect(() => {
    if (selectedClient) {
      setEditClientForm({
        name: selectedClient.name,
        roofType: selectedClient.roofType,
        claimStatus: selectedClient.claimStatus,
        carrier: selectedClient.carrier,
        lifetimeValue: String(selectedClient.lifetimeValue),
        phone: selectedClient.phone,
        email: selectedClient.email,
      });
    }
  }, [selectedClient]);

  useEffect(() => {
    if (!selectedClient) {
      setClientDocs([]);
      setDocError(null);
      return;
    }
    let active = true;
    setDocsLoading(true);
    setDocError(null);
    roarkApi
      .listDocuments({ clientId: selectedClient.id })
      .then((res) => {
        if (!active) return;
        setClientDocs(res.documents);
      })
      .catch((err) => {
        if (!active) return;
        setDocError(err instanceof Error ? err.message : 'Unable to load property documents.');
      })
      .finally(() => {
        if (active) setDocsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedClient]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== 'All' && c.claimStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.propertyAddress.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.roofType.toLowerCase().includes(q) ||
        c.carrier.toLowerCase().includes(q)
      );
    });
  }, [clients, search, statusFilter]);

  const totalPortfolio = filtered.reduce((sum, c) => sum + c.lifetimeValue, 0);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.propertyAddress.trim()) return;
    await onCreateClient({
      name: form.name.trim(),
      propertyAddress: form.propertyAddress.trim(),
      city: form.city.trim(),
      phone: form.phone.trim() || '(972) 555-0190',
      email: form.email.trim() || 'homeowner@example.com',
      roofType: form.roofType.trim(),
      roofAgeYears: Number(form.roofAgeYears) || 14,
      squareFootage: Number(form.squareFootage) || 3000,
      lifetimeValue: Number(form.lifetimeValue) || 25000,
      claimStatus: 'Inspection Scheduled',
      carrier: form.carrier.trim() || 'State Farm',
      lastServiceDate: '2026-12-12',
    });
    setForm({
      name: '',
      propertyAddress: '',
      city: 'Plano, TX',
      phone: '',
      email: '',
      roofType: 'Class 4 Impact Architectural Shingle',
      roofAgeYears: '14',
      squareFootage: '3200',
      lifetimeValue: '28500',
      carrier: 'State Farm',
    });
    setAddOpen(false);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedClient) return;

    if (file.size > 10 * 1024 * 1024) {
      setDocError('File exceeds the 10 MB maximum upload size.');
      return;
    }

    setUploadingDoc(true);
    setDocError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const mimeType = file.type || (file.name.endsWith('.txt') ? 'text/plain' : 'application/octet-stream');
      const { document } = await roarkApi.uploadDocument({
        fileName: file.name,
        mimeType,
        base64Data: dataUrl,
        category: docCategory,
        clientId: selectedClient.id,
      });
      setClientDocs((prev) => [document, ...prev]);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleDownloadDoc(doc: RoofDocumentRecord) {
    setDocError(null);
    try {
      await roarkApi.downloadDocument(doc.id, doc.fileName);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to download document.');
    }
  }

  async function handleDeleteDoc(docId: string) {
    setDocError(null);
    try {
      await roarkApi.deleteDocument(docId);
      setClientDocs((prev) => prev.filter((d) => d.id !== docId));
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to remove document.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by client, street, roof material..."
              className="h-10 w-72 max-w-full rounded-2xl border border-[#E5E9F0] bg-[#F8FAFC] pl-10 pr-4 text-sm text-[#111318] placeholder:text-[#94A3B8] shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
            />
          </div>

          <div className="flex items-center gap-1 rounded-2xl border border-[#E7EBF2] bg-[#F4F6FA]/90 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
            {(['All', 'Approved', 'Inspection Scheduled', 'Supplementing', 'Completed'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-[#111318] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                      : 'text-[#64748B] hover:text-[#111318]'
                  }`}
                >
                  {st}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="hidden sm:block text-right">
            <p className="text-[11px] text-[#64748B]">Managed Client Value</p>
            <p className="font-mono text-sm font-semibold text-[#111318] tabular-nums">
              {formatCurrency(totalPortfolio)}
            </p>
          </div>
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Client
          </Button>
        </div>
      </div>

      {/* High-Density Client Table */}
      <div className="overflow-hidden rounded-[24px] roark-card-rim">
        <div className="overflow-x-auto roark-scroll">
          <table className="w-full min-w-[820px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EEF1F6] bg-[#FAFBFD]/85 text-[11px] font-semibold tracking-[0.015em] text-[#64748B]">
                <th className="py-3.5 pl-6 pr-4">Homeowner / Property</th>
                <th className="py-3.5 px-4">Roof Specification</th>
                <th className="py-3.5 px-4">Carrier</th>
                <th className="py-3.5 px-4">Claim Stage</th>
                <th className="py-3.5 px-4 text-right">Sq Ft</th>
                <th className="py-3.5 pl-4 pr-6 text-right">Contract Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F3F7] text-sm">
              {filtered.map((client) => (
                <tr
                  key={client.id}
                  onClick={() => {
                    setSelectedClientId(client.id);
                    setEditingClient(false);
                    setConfirmDeleteClient(false);
                  }}
                  className="transition-colors hover:bg-[#F8FAFD] cursor-pointer"
                >
                  <td className="py-3.5 pl-6 pr-4">
                    <p className="font-semibold text-[#111318]">{client.name}</p>
                    <p className="text-xs text-[#64748B]">
                      {client.propertyAddress}, {client.city}
                    </p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="text-[#1E293B] font-medium">{client.roofType}</p>
                    <p className="text-xs text-[#64748B] tabular-nums">
                      {client.roofAgeYears} yrs old · Last touch {client.lastServiceDate}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-[#475569]">{client.carrier}</td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`text-xs font-semibold ${
                        client.claimStatus === 'Approved' || client.claimStatus === 'Completed'
                          ? 'text-[#16A34A]'
                          : client.claimStatus === 'Supplementing'
                            ? 'text-[#D97706]'
                            : 'text-[#2563EB]'
                      }`}
                    >
                      {client.claimStatus}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-xs text-[#475569] tabular-nums">
                    {client.squareFootage.toLocaleString()}
                  </td>
                  <td className="py-3.5 pl-4 pr-6 text-right font-mono font-semibold text-[#111318] tabular-nums">
                    {formatCurrency(client.lifetimeValue)}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-[#64748B]">
                    No matching roofing clients found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Client Detail Modal */}
      <Dialog
        open={!!selectedClient}
        onOpenChange={(o) => {
          if (!o) {
            setSelectedClientId(null);
            setEditingClient(false);
            setConfirmDeleteClient(false);
          }
        }}
      >
        <DialogContent>
          {selectedClient && (
            <>
              <DialogHeader>
                <DialogTitle>{selectedClient.name}</DialogTitle>
                <DialogDescription>
                  {selectedClient.propertyAddress}, {selectedClient.city}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#F8FAFC] p-4 border border-[#EAECEF]">
                  <div>
                    <p className="text-xs text-[#64748B]">Roof System</p>
                    <p className="font-semibold text-[#111318] mt-0.5">{selectedClient.roofType}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[#64748B]">Contract Value</p>
                    <p className="font-mono font-bold text-[#111318] mt-0.5 tabular-nums">
                      {formatCurrency(selectedClient.lifetimeValue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#64748B]">Insurance Carrier</p>
                    <p className="font-medium text-[#111318] mt-0.5">{selectedClient.carrier}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[#64748B]">Dimensions / Age</p>
                    <p className="font-mono text-[#111318] mt-0.5 tabular-nums">
                      {selectedClient.squareFootage.toLocaleString()} sq ft · {selectedClient.roofAgeYears} yrs
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] px-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Home className="h-3.5 w-3.5" /> {selectedClient.phone}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A]" /> {selectedClient.claimStatus}
                  </span>
                </div>

                {editingClient && onUpdateClient && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSavingClient(true);
                      try {
                        await onUpdateClient(selectedClient.id, {
                          name: editClientForm.name.trim(),
                          roofType: editClientForm.roofType.trim(),
                          claimStatus: editClientForm.claimStatus,
                          carrier: editClientForm.carrier.trim(),
                          lifetimeValue:
                            Number(editClientForm.lifetimeValue) || selectedClient.lifetimeValue,
                          phone: editClientForm.phone.trim(),
                          email: editClientForm.email.trim(),
                        });
                        setEditingClient(false);
                      } finally {
                        setSavingClient(false);
                      }
                    }}
                    className="rounded-2xl border border-[#EAECEF] bg-[#FAFBFD] p-3.5 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Client Name</span>
                        <input
                          required
                          value={editClientForm.name}
                          onChange={(e) =>
                            setEditClientForm({ ...editClientForm, name: e.target.value })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Claim Stage</span>
                        <select
                          value={editClientForm.claimStatus}
                          onChange={(e) =>
                            setEditClientForm({
                              ...editClientForm,
                              claimStatus: e.target.value as ClientRecord['claimStatus'],
                            })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        >
                          <option value="Inspection Scheduled">Inspection Scheduled</option>
                          <option value="Approved">Approved</option>
                          <option value="Supplementing">Supplementing</option>
                          <option value="Completed">Completed</option>
                        </select>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Carrier</span>
                        <input
                          value={editClientForm.carrier}
                          onChange={(e) =>
                            setEditClientForm({ ...editClientForm, carrier: e.target.value })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Contract Value ($)</span>
                        <input
                          type="number"
                          value={editClientForm.lifetimeValue}
                          onChange={(e) =>
                            setEditClientForm({ ...editClientForm, lifetimeValue: e.target.value })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Phone</span>
                        <input
                          value={editClientForm.phone}
                          onChange={(e) =>
                            setEditClientForm({ ...editClientForm, phone: e.target.value })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingClient(false)}
                        disabled={savingClient}
                      >
                        Cancel
                      </Button>
                      <Button size="sm" type="submit" disabled={savingClient}>
                        Save Client
                      </Button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {onUpdateClient && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditingClient((v) => !v)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {editingClient ? 'Close Edit' : 'Edit Client'}
                    </Button>
                  )}
                  {onDeleteClient && (
                    confirmDeleteClient ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteClient(false)}
                          disabled={savingClient}
                        >
                          Keep
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={savingClient}
                          onClick={async () => {
                            setSavingClient(true);
                            try {
                              await onDeleteClient(selectedClient.id);
                              setSelectedClientId(null);
                              setConfirmDeleteClient(false);
                            } finally {
                              setSavingClient(false);
                            }
                          }}
                        >
                          Confirm Delete
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmDeleteClient(true)}
                        className="text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Client
                      </Button>
                    )
                  )}
                </div>

                {/* Documents & Inspection Photos */}
                <div className="border-t border-[#EEF1F6] pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#111318]">
                      Documents &amp; Inspection Photos
                    </p>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Document category"
                        value={docCategory}
                        onChange={(e) => setDocCategory(e.target.value as RoofDocumentCategory)}
                        className="h-8 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#111318]"
                      >
                        {DOCUMENT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111318] hover:bg-[#F1F5F9] cursor-pointer transition-colors">
                        {uploadingDoc ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3B82F6]" />
                        ) : (
                          <Upload className="h-3.5 w-3.5 text-[#3B82F6]" />
                        )}
                        <span>{uploadingDoc ? 'Uploading...' : 'Upload File'}</span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf,.txt"
                          disabled={uploadingDoc}
                          onChange={handleFileUpload}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {docError && (
                    <p className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                      {docError}
                    </p>
                  )}

                  <div className="space-y-1.5 max-h-44 overflow-y-auto roark-scroll">
                    {docsLoading ? (
                      <p className="py-3 text-xs text-[#64748B]">Loading property files...</p>
                    ) : clientDocs.length === 0 ? (
                      <p className="py-3 text-xs text-[#94A3B8]">
                        No inspection photos or scope PDFs uploaded yet.
                      </p>
                    ) : (
                      clientDocs.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[#ECEFF5] bg-[#FAFBFD] px-3 py-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="h-4 w-4 text-[#475569] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#111318] truncate">
                                {doc.fileName}
                              </p>
                              <p className="text-[11px] text-[#64748B]">
                                {doc.category} · {formatBytes(doc.sizeBytes)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Download ${doc.fileName}`}
                              onClick={() => handleDownloadDoc(doc)}
                              className="p-1.5 rounded-lg text-[#475569] hover:text-[#111318] hover:bg-white cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${doc.fileName}`}
                              onClick={() => handleDeleteDoc(doc.id)}
                              className="p-1.5 rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-white cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Add Client Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Property Client</DialogTitle>
            <DialogDescription>
              Register a homeowner or commercial property into Roark&apos;s recovery directory.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Client Name</span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Jordan & Chloe Vance"
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>City / State</span>
                <input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Property Street Address</span>
              <input
                required
                value={form.propertyAddress}
                onChange={(e) => setForm({ ...form, propertyAddress: e.target.value })}
                placeholder="4812 Preston Meadow Dr"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Carrier</span>
                <input
                  value={form.carrier}
                  onChange={(e) => setForm({ ...form, carrier: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Roof Age (yrs)</span>
                <input
                  type="number"
                  value={form.roofAgeYears}
                  onChange={(e) => setForm({ ...form, roofAgeYears: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318] font-mono"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Est. Value ($)</span>
                <input
                  type="number"
                  value={form.lifetimeValue}
                  onChange={(e) => setForm({ ...form, lifetimeValue: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318] font-mono"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Client</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
