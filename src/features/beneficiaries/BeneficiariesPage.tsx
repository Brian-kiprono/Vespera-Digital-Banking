import React, { useState } from 'react';
import { UserPlus, Search, Trash2, Pencil, Send } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { SUPPORTED_CURRENCIES } from '../../shared/currency.ts';
import { formatShortDate } from '../../lib/utils.ts';
import type { Beneficiary } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  EmptyState,
  FormField,
  Modal,
  SelectInput,
  StatusText,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

export function BeneficiariesPage({
  beneficiaries,
  onRefresh,
  onStartTransfer,
}: {
  beneficiaries: Beneficiary[];
  onRefresh: () => Promise<void>;
  onStartTransfer: () => void;
}) {
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Beneficiary | null>(null);

  // Form fields
  const [displayName, setDisplayName] = useState('');
  const [beneficiaryType, setBeneficiaryType] = useState<'INTERNAL_SIMULATED' | 'EXTERNAL_PLACEHOLDER'>(
    'INTERNAL_SIMULATED'
  );
  const [targetAccountCode, setTargetAccountCode] = useState('');
  const [maskedAccount, setMaskedAccount] = useState('');
  const [providerName, setProviderName] = useState('Vespera Simulation Network');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP' | 'KES'>('USD');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const filtered = beneficiaries.filter((b) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      b.display_name.toLowerCase().includes(q) ||
      b.provider_name.toLowerCase().includes(q) ||
      b.masked_account.toLowerCase().includes(q)
    );
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/beneficiaries', {
        method: 'POST',
        body: {
          displayName,
          beneficiaryType,
          targetAccountCode: beneficiaryType === 'INTERNAL_SIMULATED' ? targetAccountCode : undefined,
          maskedAccount,
          providerName,
          currency,
        },
      });
      setCreateOpen(false);
      setDisplayName('');
      setTargetAccountCode('');
      setMaskedAccount('');
      setFeedback('Beneficiary saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to add beneficiary.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest(`/api/beneficiaries/${editTarget.id}`, {
        method: 'PATCH',
        body: { displayName },
      });
      setEditTarget(null);
      setFeedback('Beneficiary updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Update failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/beneficiaries/${id}`, { method: 'DELETE' });
      setFeedback('Beneficiary removed.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Beneficiaries
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage internal simulated recipients and external placeholder contacts. External accounts remain marked Unverified until a real verification provider is connected.
          </p>
        </div>
        <Button
          onClick={() => {
            setError(null);
            setCreateOpen(true);
          }}
        >
          <UserPlus className="w-4 h-4" />
          <span>Add Beneficiary</span>
        </Button>
      </div>

      {error && <AlertBanner type="error" message={error} />}
      {feedback && <AlertBanner type="success" message={feedback} />}

      <Surface className="p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <TextInput
            aria-label="Search beneficiaries"
            placeholder="Search recipients, banks, or account masks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </Surface>

      <Surface className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            title="No beneficiaries found"
            description="Add an internal simulated Vespera account code (e.g. VSP-CUR-448832) or an external placeholder recipient."
            actionLabel="Add Beneficiary"
            onAction={() => setCreateOpen(true)}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">Recipient</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Account Mask</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-4">Added</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {filtered.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3.5 px-6">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{b.display_name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {b.provider_name} · {b.currency}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono text-slate-600 dark:text-slate-400">
                      {b.beneficiary_type === 'INTERNAL_SIMULATED' ? 'Internal Sim' : 'External Placeholder'}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {b.masked_account}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusText status={b.verification_status} />
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                      {formatShortDate(b.created_at)}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <div className="inline-flex items-center gap-1">
                        {b.beneficiary_type === 'INTERNAL_SIMULATED' && (
                          <Button variant="ghost" size="sm" onClick={onStartTransfer}>
                            <Send className="w-3.5 h-3.5" />
                            <span>Transfer</span>
                          </Button>
                        )}
                        <button
                          type="button"
                          aria-label={`Edit ${b.display_name}`}
                          onClick={() => {
                            setEditTarget(b);
                            setDisplayName(b.display_name);
                            setError(null);
                          }}
                          className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${b.display_name}`}
                          onClick={() => void handleDelete(b.id)}
                          className="p-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Add Beneficiary Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Beneficiary"
        subtitle="Internal simulated recipients link via Vespera routing code (e.g. VSP-CUR-448832)."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <AlertBanner type="error" message={error} />}
          <FormField label="Beneficiary Type" htmlFor="ben-type">
            <SelectInput
              id="ben-type"
              value={beneficiaryType}
              onChange={(e) => {
                const next = e.target.value as typeof beneficiaryType;
                setBeneficiaryType(next);
                setProviderName(
                  next === 'INTERNAL_SIMULATED'
                    ? 'Vespera Simulation Network'
                    : 'External Bank (Provider Required)'
                );
              }}
            >
              <option value="INTERNAL_SIMULATED">Internal Simulated Vespera Account</option>
              <option value="EXTERNAL_PLACEHOLDER">External Recipient (Placeholder Only)</option>
            </SelectInput>
          </FormField>

          <FormField label="Recipient Display Name" htmlFor="ben-name">
            <TextInput
              id="ben-name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Elena Vance"
            />
          </FormField>

          {beneficiaryType === 'INTERNAL_SIMULATED' && (
            <FormField
              label="Target Vespera Routing Code"
              htmlFor="ben-code"
              hint="Example seeded recipient: VSP-CUR-448832"
            >
              <TextInput
                id="ben-code"
                required
                value={targetAccountCode}
                onChange={(e) => setTargetAccountCode(e.target.value)}
                placeholder="VSP-CUR-448832"
                className="font-mono"
              />
            </FormField>
          )}

          <div className="grid grid-cols-2 gap-4">
            <FormField label="Masked Account Reference" htmlFor="ben-mask">
              <TextInput
                id="ben-mask"
                required
                value={maskedAccount}
                onChange={(e) => setMaskedAccount(e.target.value)}
                placeholder="VSP-••••-8832"
                className="font-mono"
              />
            </FormField>
            <FormField label="Currency" htmlFor="ben-curr">
              <SelectInput
                id="ben-curr"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as typeof currency)}
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          </div>

          <FormField label="Bank / Provider Name" htmlFor="ben-prov">
            <TextInput
              id="ben-prov"
              required
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Beneficiary'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Beneficiary Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Rename Beneficiary"
      >
        <form onSubmit={handleEdit} className="space-y-4">
          <FormField label="Display Name" htmlFor="ben-edit-name">
            <TextInput
              id="ben-edit-name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Save
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
