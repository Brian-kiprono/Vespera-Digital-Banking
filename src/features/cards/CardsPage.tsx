import React, { useState } from 'react';
import { Snowflake, Play, SlidersHorizontal, ShieldAlert } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../lib/api.ts';
import { formatMinorUnits, parseMajorToMinor } from '../../shared/currency.ts';
import { useAuth } from '../../hooks/useAuth.tsx';
import type { LedgerTransaction, VirtualCard } from '../../types/banking.ts';
import {
  AlertBanner,
  Button,
  EmptyState,
  FormField,
  Modal,
  StatusText,
  Surface,
  TextInput,
} from '../../components/ui/Primitives.tsx';

export function CardsPage({
  cards,
  transactions,
  onRefresh,
}: {
  cards: VirtualCard[];
  transactions: LedgerTransaction[];
  onRefresh: () => Promise<void>;
}) {
  const { hideBalances } = useAuth();
  const [editingCard, setEditingCard] = useState<VirtualCard | null>(null);
  const [dailyInput, setDailyInput] = useState('');
  const [monthlyInput, setMonthlyInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const toggleFreeze = async (card: VirtualCard) => {
    setError(null);
    setFeedback(null);
    setBusyId(card.id);
    const nextStatus = card.status === 'ACTIVE' ? 'FROZEN' : 'ACTIVE';
    try {
      await apiRequest(`/api/cards/${card.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setFeedback(`Virtual card ${card.last4} is now ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update card status.');
    } finally {
      setBusyId(null);
    }
  };

  const openLimitsModal = (card: VirtualCard) => {
    setError(null);
    setEditingCard(card);
    setDailyInput((card.daily_limit_minor / 100).toFixed(2));
    setMonthlyInput((card.monthly_limit_minor / 100).toFixed(2));
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCard) return;
    setError(null);
    setBusyId(editingCard.id);
    try {
      const dailyLimitMinor = parseMajorToMinor(dailyInput, editingCard.currency);
      const monthlyLimitMinor = parseMajorToMinor(monthlyInput, editingCard.currency);
      await apiRequest(`/api/cards/${editingCard.id}`, {
        method: 'PATCH',
        body: { dailyLimitMinor, monthlyLimitMinor },
      });
      setEditingCard(null);
      setFeedback('Simulated spending limits updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid spending limits.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Simulated Virtual Cards
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Demonstration virtual debit cards. Full PANs and CVVs are never generated or stored. Real card issuing requires a PCI-compliant tokenized issuer.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} />}
      {feedback && <AlertBanner type="success" message={feedback} />}

      {cards.length === 0 ? (
        <Surface>
          <EmptyState
            title="No virtual cards issued"
            description="Starter virtual cards are provisioned automatically when an account is registered."
          />
        </Surface>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {cards.map((card) => {
            const linkedTxs = transactions
              .filter((t) => t.primary_account_id === card.account_id && t.tx_type === 'PAYMENT_SIM')
              .slice(0, 4);

            return (
              <Surface key={card.id} className="p-6 space-y-5">
                {/* Virtual Card Artwork */}
                <div
                  className={`rounded-xl p-6 text-white relative overflow-hidden transition-opacity ${
                    card.status === 'FROZEN'
                      ? 'bg-slate-700 opacity-85'
                      : 'bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="font-display font-semibold tracking-wide">
                      VESPERA VIRTUAL
                    </span>
                    <span className="font-mono uppercase">{card.status}</span>
                  </div>

                  <p className="mt-8 font-mono tabular-nums text-lg sm:text-xl tracking-widest">
                    {card.masked_pan}
                  </p>

                  <div className="mt-6 flex items-end justify-between text-xs">
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase">Cardholder</p>
                      <p className="mt-0.5 font-medium tracking-wide">{card.cardholder_name}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-slate-400 uppercase">Valid Thru</p>
                      <p className="mt-0.5 font-mono">
                        {String(card.expiry_month).padStart(2, '0')}/{String(card.expiry_year).slice(-2)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Details & Limits */}
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Linked Account</p>
                    <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {card.account_name} ({card.account_masked})
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Status</p>
                    <div className="mt-0.5">
                      <StatusText status={card.status} />
                    </div>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Daily Limit</p>
                    <p className="mt-0.5 font-mono tabular-nums font-semibold">
                      {formatMinorUnits(card.daily_limit_minor, card.currency, { masked: hideBalances })}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Monthly Limit</p>
                    <p className="mt-0.5 font-mono tabular-nums font-semibold">
                      {formatMinorUnits(card.monthly_limit_minor, card.currency, { masked: hideBalances })}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <Button
                    variant={card.status === 'ACTIVE' ? 'secondary' : 'primary'}
                    size="sm"
                    disabled={busyId === card.id}
                    onClick={() => void toggleFreeze(card)}
                  >
                    {card.status === 'ACTIVE' ? (
                      <>
                        <Snowflake className="w-3.5 h-3.5" />
                        <span>Freeze Card</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Unfreeze Card</span>
                      </>
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openLimitsModal(card)}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Spending Limits</span>
                  </Button>
                </div>

                {/* Associated Card Account Payments */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Recent Linked Account Activity
                  </p>
                  {linkedTxs.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No simulated payment activity on linked account.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {linkedTxs.map((tx) => (
                        <div key={tx.id} className="flex justify-between text-xs">
                          <span className="text-slate-600 dark:text-slate-400 truncate max-w-[220px]">
                            {tx.description}
                          </span>
                          <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMinorUnits(-tx.amount_minor, tx.currency, { masked: hideBalances })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      <Surface className="p-4 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
        <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0" />
        <span>
          PCI-DSS Boundary: Vespera does not collect real card numbers, issue regulated payment cards, or store CVV security codes.
        </span>
      </Surface>

      <Modal
        open={Boolean(editingCard)}
        onClose={() => setEditingCard(null)}
        title="Configure Simulated Spending Limits"
        subtitle={editingCard ? `${editingCard.card_label} (${editingCard.masked_pan})` : undefined}
      >
        <form onSubmit={handleSaveLimits} className="space-y-4">
          <FormField label={`Daily Limit (${editingCard?.currency ?? 'USD'})`} htmlFor="card-daily">
            <TextInput
              id="card-daily"
              required
              value={dailyInput}
              onChange={(e) => setDailyInput(e.target.value)}
              className="font-mono tabular-nums"
            />
          </FormField>
          <FormField label={`Monthly Limit (${editingCard?.currency ?? 'USD'})`} htmlFor="card-monthly">
            <TextInput
              id="card-monthly"
              required
              value={monthlyInput}
              onChange={(e) => setMonthlyInput(e.target.value)}
              className="font-mono tabular-nums"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditingCard(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={Boolean(busyId)}>
              Save Limits
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
