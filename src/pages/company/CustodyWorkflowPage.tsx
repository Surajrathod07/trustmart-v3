import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  History,
  Lock,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, formatDateTime } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  EmptyState,
  NeuButton,
  NeuCard,
  NeuInput,
  NeuTextarea,
  SkeletonBlock,
  StatusLabel,
} from '../../components/NeumorphicUI';
import type { V4Role } from '../../shared/authRoles';

type CustodyStage =
  | 'AT_FACTORY'
  | 'IN_TRANSIT_TO_INVENTORY'
  | 'AT_INVENTORY'
  | 'DISCREPANCY_HOLD'
  | 'IN_TRANSIT_TO_DISPATCH'
  | 'AT_DISPATCH_HUB'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED_TO_CUSTOMER';

type CustodyEventType =
  | 'FACTORY_BOUND'
  | 'FACTORY_RELEASED'
  | 'INVENTORY_RECEIVED'
  | 'INVENTORY_HELD'
  | 'INVENTORY_RELEASED'
  | 'DISPATCH_RECEIVED'
  | 'COURIER_ASSIGNED'
  | 'DISPATCH_RELEASED'
  | 'DELIVERY_PICKED_UP'
  | 'DELIVERY_HANDOVER_VERIFIED'
  | 'DISCREPANCY_FLAGGED';

type SealCheckStatus =
  | 'NOT_CHECKED'
  | 'PASSED'
  | 'MISMATCH'
  | 'QUALITY_INSUFFICIENT'
  | 'TAMPERED';

interface CustodyUnitRow {
  productUnitId: string;
  unitCode: string;
  serialNumber: string;
  batchNumber: string;
  unitStatus: string;
  hasPufSeal: boolean;
  productName: string;
  productBrand: string;
  productCategory: string;
  stage: CustodyStage;
  stageLabel: string;
  holdFlag: boolean;
  lastSealCheckStatus: SealCheckStatus;
  lastEventHash: string | null;
  version: number;
  currentFacilityId: string | null;
  currentFacilityCode: string | null;
  currentFacilityName: string | null;
  assignedCourierUserId: string | null;
  assignedCourierName: string | null;
  assignedCourierEmail: string | null;
  orderId: string | null;
  orderItemId: string | null;
  orderNumber: string | null;
  orderStatus: string | null;
  updatedAt: string | null;
}

interface CourierOption {
  userId: string;
  name: string;
  email: string;
  facilityId: string | null;
  facilityCode: string | null;
  facilityName: string | null;
}

interface LedgerEventRow {
  id: string;
  eventType: string;
  fromStage: string | null;
  toStage: string;
  actorName: string;
  actorEmail: string;
  actorRole: V4Role;
  qrCheckPassed: boolean;
  sealCheckStatus: SealCheckStatus;
  sealScore: number | null;
  notes: string;
  prevEventHash: string;
  eventHash: string;
  createdAt: string;
}

interface ChainIntegrity {
  valid: boolean;
  brokenAtIndex: number | null;
  reason?: string;
}

interface DiscrepancyRow {
  id: string;
  productUnitId: string;
  unitCode: string;
  serialNumber: string;
  productName: string;
  orderId: string | null;
  reportedByUserId: string;
  reportedByName: string;
  reportedByRole: V4Role;
  severity: string;
  reason: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_CLEARED' | 'RESOLVED_QUARANTINED';
  resolvedByUserId: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

interface EventOption {
  eventType: CustodyEventType;
  label: string;
  requiresQr: boolean;
  requiresCourier: boolean;
  allowedFrom: CustodyStage[];
  roles: V4Role[];
}

const EVENT_OPTIONS: EventOption[] = [
  {
    eventType: 'FACTORY_BOUND',
    label: 'Bind Unit to Order (Sync → Processing)',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['AT_FACTORY'],
    roles: ['CP1'],
  },
  {
    eventType: 'FACTORY_RELEASED',
    label: 'Release from Factory → Inventory',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['AT_FACTORY'],
    roles: ['CP1'],
  },
  {
    eventType: 'INVENTORY_RECEIVED',
    label: 'Receive at Inventory Warehouse',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['IN_TRANSIT_TO_INVENTORY'],
    roles: ['CP2'],
  },
  {
    eventType: 'INVENTORY_HELD',
    label: 'Place Unit on Inventory Hold',
    requiresQr: false,
    requiresCourier: false,
    allowedFrom: ['IN_TRANSIT_TO_INVENTORY', 'AT_INVENTORY'],
    roles: ['CP2'],
  },
  {
    eventType: 'INVENTORY_RELEASED',
    label: 'Release from Inventory → Dispatch Hub',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['AT_INVENTORY'],
    roles: ['CP2'],
  },
  {
    eventType: 'DISPATCH_RECEIVED',
    label: 'Receive Parcel at Dispatch Hub',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['IN_TRANSIT_TO_DISPATCH'],
    roles: ['CP3'],
  },
  {
    eventType: 'COURIER_ASSIGNED',
    label: 'Assign CP4 Delivery Courier',
    requiresQr: false,
    requiresCourier: true,
    allowedFrom: ['AT_DISPATCH_HUB'],
    roles: ['CP3'],
  },
  {
    eventType: 'DISPATCH_RELEASED',
    label: 'Release to Courier (Sync → Shipped)',
    requiresQr: true,
    requiresCourier: true,
    allowedFrom: ['AT_DISPATCH_HUB'],
    roles: ['CP3'],
  },
  {
    eventType: 'DELIVERY_PICKED_UP',
    label: 'Confirm Courier Pickup',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['OUT_FOR_DELIVERY'],
    roles: ['CP4'],
  },
  {
    eventType: 'DELIVERY_HANDOVER_VERIFIED',
    label: 'Verify Handover (Sync → Delivered)',
    requiresQr: true,
    requiresCourier: false,
    allowedFrom: ['OUT_FOR_DELIVERY'],
    roles: ['CP4'],
  },
  {
    eventType: 'DISCREPANCY_FLAGGED',
    label: 'Flag Seal Tamper / Discrepancy Hold',
    requiresQr: false,
    requiresCourier: false,
    allowedFrom: [
      'AT_FACTORY',
      'IN_TRANSIT_TO_INVENTORY',
      'AT_INVENTORY',
      'IN_TRANSIT_TO_DISPATCH',
      'AT_DISPATCH_HUB',
      'OUT_FOR_DELIVERY',
    ],
    roles: ['CP1', 'CP2', 'CP3', 'CP4'],
  },
];

const SEAL_OPTIONS: { value: SealCheckStatus; label: string }[] = [
  { value: 'PASSED', label: 'Seal Check Passed' },
  { value: 'NOT_CHECKED', label: 'Not Checked' },
  { value: 'QUALITY_INSUFFICIENT', label: 'Quality Insufficient (Recapture)' },
  { value: 'MISMATCH', label: 'Mismatch (Forces Hold)' },
  { value: 'TAMPERED', label: 'Tampered (Forces Critical Hold)' },
];

const STAGE_CLASS: Record<CustodyStage, string> = {
  AT_FACTORY: 'text-slate-700',
  IN_TRANSIT_TO_INVENTORY: 'text-amber-700',
  AT_INVENTORY: 'text-slate-700',
  DISCREPANCY_HOLD: 'text-[#DC2626]',
  IN_TRANSIT_TO_DISPATCH: 'text-amber-700',
  AT_DISPATCH_HUB: 'text-slate-700',
  OUT_FOR_DELIVERY: 'text-emerald-700',
  DELIVERED_TO_CUSTOMER: 'text-[#059669]',
};

type CustodyTab = 'units' | 'discrepancies';

export const CustodyWorkflowPage: React.FC = () => {
  const { user, scopeEpoch } = useAuth();
  const { showToast } = useToast();
  const activeRole = user?.activeRole ?? null;
  const isAdmin = activeRole === 'COMPANY_ADMIN';
  const canPickCouriers = activeRole === 'CP3' || activeRole === 'COMPANY_ADMIN';

  const [tab, setTab] = useState<CustodyTab>('units');
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState<string | null>(null);
  const [units, setUnits] = useState<CustodyUnitRow[]>([]);
  const [discrepancies, setDiscrepancies] = useState<DiscrepancyRow[]>([]);
  const [couriers, setCouriers] = useState<CourierOption[]>([]);
  const [search, setSearch] = useState('');

  // Handover modal state
  const [handoverUnit, setHandoverUnit] = useState<CustodyUnitRow | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CustodyEventType | ''>('');
  const [qrPayload, setQrPayload] = useState('');
  const [sealStatus, setSealStatus] = useState<SealCheckStatus>('PASSED');
  const [selectedCourierId, setSelectedCourierId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Ledger drawer state
  const [ledgerUnitId, setLedgerUnitId] = useState<string | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerEvents, setLedgerEvents] = useState<LedgerEventRow[]>([]);
  const [ledgerIntegrity, setLedgerIntegrity] = useState<ChainIntegrity | null>(null);
  const [ledgerMeta, setLedgerMeta] = useState<{
    unitCode: string;
    productName: string;
    stageLabel: string;
    holdFlag: boolean;
  } | null>(null);

  // Admin discrepancy resolution state
  const [resolveTarget, setResolveTarget] = useState<DiscrepancyRow | null>(null);
  const [resolutionChoice, setResolutionChoice] = useState<'CLEARED' | 'QUARANTINED'>('CLEARED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolving, setResolving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setMigrationRequired(null);
    try {
      const [unitRes, discRes, courierRes] = await Promise.all([
        apiRequest<{ units: CustodyUnitRow[] }>('/api/custody/units'),
        apiRequest<{ discrepancies: DiscrepancyRow[] }>('/api/custody/discrepancies'),
        canPickCouriers
          ? apiRequest<{ couriers: CourierOption[] }>('/api/custody/couriers')
          : Promise.resolve({ couriers: [] }),
      ]);
      setUnits(unitRes.units);
      setDiscrepancies(discRes.discrepancies);
      setCouriers(courierRes.couriers);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'V4_CUSTODY_MIGRATION_REQUIRED') {
        setMigrationRequired(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to load custody ledger.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [canPickCouriers, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, scopeEpoch]);

  const availableActionsForUnit = useCallback(
    (unit: CustodyUnitRow): EventOption[] => {
      if (!activeRole || isAdmin) return [];
      return EVENT_OPTIONS.filter((opt) => {
        if (!opt.roles.includes(activeRole)) return false;
        if (unit.holdFlag && opt.eventType !== 'DISCREPANCY_FLAGGED' && opt.eventType !== 'INVENTORY_HELD') {
          return false;
        }
        return opt.allowedFrom.includes(unit.stage);
      });
    },
    [activeRole, isAdmin]
  );

  const openHandoverModal = (unit: CustodyUnitRow) => {
    const options = availableActionsForUnit(unit);
    setHandoverUnit(unit);
    setSelectedEvent(options[0]?.eventType ?? '');
    setQrPayload('');
    setSealStatus('PASSED');
    setSelectedCourierId(unit.assignedCourierUserId ?? '');
    setNotes('');
  };

  const openLedgerDrawer = async (unit: CustodyUnitRow) => {
    setLedgerUnitId(unit.productUnitId);
    setLedgerLoading(true);
    setLedgerEvents([]);
    setLedgerIntegrity(null);
    setLedgerMeta({
      unitCode: unit.unitCode,
      productName: unit.productName,
      stageLabel: unit.stageLabel,
      holdFlag: unit.holdFlag,
    });
    try {
      const res = await apiRequest<{
        unit: { unitCode: string; productName: string; stageLabel: string; holdFlag: boolean };
        events: LedgerEventRow[];
        chainIntegrity: ChainIntegrity;
      }>(`/api/custody/units/${unit.productUnitId}/ledger`);
      setLedgerMeta(res.unit);
      setLedgerEvents(res.events);
      setLedgerIntegrity(res.chainIntegrity);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load unit ledger.', 'error');
      setLedgerUnitId(null);
    } finally {
      setLedgerLoading(false);
    }
  };

  const selectedEventDef = useMemo(
    () => EVENT_OPTIONS.find((opt) => opt.eventType === selectedEvent) ?? null,
    [selectedEvent]
  );

  const handleSubmitHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverUnit || !selectedEvent) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        forcedHold: boolean;
        stageLabel: string;
        syncedOrderStatus: string | null;
        message: string;
      }>('/api/custody/handover', {
        method: 'POST',
        body: JSON.stringify({
          productUnitId: handoverUnit.productUnitId,
          eventType: selectedEvent,
          orderId: handoverUnit.orderId,
          assignedCourierUserId: selectedCourierId || null,
          qrPayload: qrPayload.trim() || null,
          sealCheckStatus: sealStatus,
          notes: notes.trim(),
        }),
      });
      if (res.forcedHold) {
        showToast(`Forced Discrepancy Hold recorded: ${res.message}`, 'error');
      } else {
        const syncText = res.syncedOrderStatus ? ` Order synced → ${res.syncedOrderStatus}.` : '';
        showToast(`Handover recorded (${res.stageLabel}).${syncText}`, 'success');
      }
      setHandoverUnit(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Handover submission failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveDiscrepancy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setResolving(true);
    try {
      await apiRequest(`/api/custody/discrepancies/${resolveTarget.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          resolution: resolutionChoice,
          resolutionNote: resolutionNote.trim(),
        }),
      });
      showToast(
        resolutionChoice === 'CLEARED'
          ? 'Discrepancy cleared and returned to Inventory review.'
          : 'Unit retained in Quarantine Hold.',
        'success'
      );
      setResolveTarget(null);
      setResolutionNote('');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to resolve discrepancy.', 'error');
    } finally {
      setResolving(false);
    }
  };

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return units;
    return units.filter(
      (u) =>
        u.unitCode.toLowerCase().includes(q) ||
        u.serialNumber.toLowerCase().includes(q) ||
        u.productName.toLowerCase().includes(q) ||
        (u.orderNumber && u.orderNumber.toLowerCase().includes(q)) ||
        u.stageLabel.toLowerCase().includes(q)
    );
  }, [units, search]);

  const openDiscrepancyCount = discrepancies.filter(
    (d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW'
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C] tracking-tight">
            Custody Handover Ledger
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Append-only SHA-256 chain of custody across checkpoints CP1–CP4 with synchronized order
            status updates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <NeuButton onClick={() => void loadData()} disabled={loading}>
            <span className="inline-flex items-center gap-1.5">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </span>
          </NeuButton>
        </div>
      </div>

      {isAdmin && (
        <NeuCard className="p-4 border border-amber-200/70 bg-amber-50/40 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <span className="font-semibold">Separation of Duties Active:</span> Company
            Administrators have read-only oversight of unit handovers and may only resolve open
            discrepancy holds reported by another operator.
          </div>
        </NeuCard>
      )}

      {migrationRequired && (
        <NeuCard className="p-5 border border-amber-300/80 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-semibold text-[#1A202C]">Database Migration Required</h2>
            <p className="text-sm text-slate-600 mt-1">{migrationRequired}</p>
            <p className="text-xs text-slate-500 mt-2">
              Run <code className="font-mono">npm run db:migrate:v4:test</code> against your
              isolated testing database to enable the custody ledger tables.
            </p>
          </div>
        </NeuCard>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex gap-2">
          <NeuButton
            variant={tab === 'units' ? 'primary' : 'default'}
            onClick={() => setTab('units')}
          >
            <span className="inline-flex items-center gap-1.5">
              <ArrowRightLeft className="w-4 h-4" />
              Units ({units.length})
            </span>
          </NeuButton>
          <NeuButton
            variant={tab === 'discrepancies' ? 'primary' : 'default'}
            onClick={() => setTab('discrepancies')}
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" />
              Discrepancies ({openDiscrepancyCount} open)
            </span>
          </NeuButton>
        </div>

        {tab === 'units' && (
          <div className="sm:w-72">
            <NeuInput
              placeholder="Search unit, serial, order..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          <SkeletonBlock className="h-24" />
          <SkeletonBlock className="h-24" />
          <SkeletonBlock className="h-24" />
        </div>
      ) : tab === 'units' ? (
        filteredUnits.length === 0 ? (
          <EmptyState
            icon={<Package className="w-6 h-6" />}
            title={activeRole === 'CP4' ? 'No assigned parcels' : 'No units in custody view'}
            description={
              activeRole === 'CP4'
                ? 'Delivery couriers only see parcels explicitly assigned to them by a Dispatch Hub (CP3) operator.'
                : 'Register product units at Factory (CP1) to begin tracking their chain of custody.'
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredUnits.map((unit) => {
              const actions = availableActionsForUnit(unit);
              return (
                <NeuCard key={unit.productUnitId} className="p-5">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-display font-bold text-[#1A202C]">
                          {unit.unitCode}
                        </span>
                        <span className="text-sm text-slate-600">{unit.productName}</span>
                        {unit.holdFlag && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626]">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Discrepancy Hold
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>Serial: {unit.serialNumber}</span>
                        <span className={`font-semibold ${STAGE_CLASS[unit.stage]}`}>
                          {unit.stageLabel}
                        </span>
                        {unit.orderNumber ? (
                          <span className="inline-flex items-center gap-1.5">
                            Order {unit.orderNumber}
                            {unit.orderStatus && <StatusLabel status={unit.orderStatus} />}
                          </span>
                        ) : (
                          <span>Unbound order</span>
                        )}
                        {unit.assignedCourierName && (
                          <span className="inline-flex items-center gap-1">
                            <Truck className="w-3.5 h-3.5 text-[#059669]" />
                            Courier: {unit.assignedCourierName}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <NeuButton onClick={() => void openLedgerDrawer(unit)}>
                        <span className="inline-flex items-center gap-1.5">
                          <History className="w-4 h-4" />
                          Ledger
                        </span>
                      </NeuButton>
                      {!isAdmin && actions.length > 0 && (
                        <NeuButton variant="primary" onClick={() => openHandoverModal(unit)}>
                          <span className="inline-flex items-center gap-1.5">
                            <ClipboardCheck className="w-4 h-4" />
                            Record Handover
                          </span>
                        </NeuButton>
                      )}
                    </div>
                  </div>
                </NeuCard>
              );
            })}
          </div>
        )
      ) : discrepancies.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-6 h-6" />}
          title="No discrepancy tickets"
          description="Tampered or mismatched seal checks automatically place units on hold and create a ticket here."
        />
      ) : (
        <div className="space-y-3">
          {discrepancies.map((disc) => {
            const isOpen = disc.status === 'OPEN' || disc.status === 'UNDER_REVIEW';
            const isSelfReporter = disc.reportedByUserId === user?.id;
            return (
              <NeuCard key={disc.id} className="p-5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-display font-bold text-[#1A202C]">{disc.unitCode}</span>
                      <span className="text-sm text-slate-600">{disc.productName}</span>
                      <span
                        className={`text-xs font-semibold ${
                          isOpen ? 'text-[#DC2626]' : 'text-[#059669]'
                        }`}
                      >
                        {disc.status.replace('_', ' ')}
                      </span>
                      <span className="text-xs text-slate-500">{disc.severity}</span>
                    </div>
                    <p className="text-sm text-slate-700">{disc.reason}</p>
                    <p className="text-xs text-slate-500">
                      Reported by {disc.reportedByName} ({disc.reportedByRole}) ·{' '}
                      {formatDateTime(disc.createdAt)}
                    </p>
                    {disc.resolutionNote && (
                      <p className="text-xs text-[#047857] mt-1">
                        Resolution note: {disc.resolutionNote}
                      </p>
                    )}
                  </div>

                  {isAdmin && isOpen && (
                    <div className="shrink-0">
                      <NeuButton
                        variant="primary"
                        disabled={isSelfReporter}
                        title={
                          isSelfReporter
                            ? 'You cannot resolve a discrepancy that you personally reported.'
                            : undefined
                        }
                        onClick={() => {
                          setResolveTarget(disc);
                          setResolutionChoice('CLEARED');
                          setResolutionNote('');
                        }}
                      >
                        {isSelfReporter ? 'Independent Review Required' : 'Resolve Hold'}
                      </NeuButton>
                    </div>
                  )}
                </div>
              </NeuCard>
            );
          })}
        </div>
      )}

      {/* Handover Modal */}
      {handoverUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <NeuCard className="w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#1A202C]">
                  Record Custody Handover
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  {handoverUnit.unitCode} · {handoverUnit.stageLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHandoverUnit(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#1A202C] cursor-pointer"
                aria-label="Close handover dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitHandover} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Handover Event ({activeRole})
                </label>
                <select
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm text-[#1A202C]"
                  value={selectedEvent}
                  onChange={(e) => setSelectedEvent(e.target.value as CustodyEventType)}
                  required
                >
                  {availableActionsForUnit(handoverUnit).map((opt) => (
                    <option key={opt.eventType} value={opt.eventType}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {selectedEventDef?.requiresQr && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Unit QR Identity Payload (Server-Verified)
                  </label>
                  <NeuInput
                    placeholder="TM1:..."
                    value={qrPayload}
                    onChange={(e) => setQrPayload(e.target.value)}
                    required
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    Verified against the unit&apos;s stored SHA-256 hash using constant-time
                    comparison.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Optical Seal Inspection Result
                </label>
                <select
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm text-[#1A202C]"
                  value={sealStatus}
                  onChange={(e) => setSealStatus(e.target.value as SealCheckStatus)}
                >
                  {SEAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {selectedEventDef?.requiresCourier && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Assign Eligible CP4 Courier
                  </label>
                  <select
                    className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm text-[#1A202C]"
                    value={selectedCourierId}
                    onChange={(e) => setSelectedCourierId(e.target.value)}
                    required
                  >
                    <option value="">Select active CP4 courier...</option>
                    {couriers.map((c) => (
                      <option key={c.userId} value={c.userId}>
                        {c.name} ({c.email})
                        {c.facilityCode ? ` · ${c.facilityCode}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Handover Notes
                </label>
                <NeuTextarea
                  rows={3}
                  placeholder="Optional inspection note..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <NeuButton type="button" onClick={() => setHandoverUnit(null)}>
                  Cancel
                </NeuButton>
                <NeuButton type="submit" variant="primary" disabled={submitting}>
                  {submitting ? 'Recording...' : 'Confirm & Append'}
                </NeuButton>
              </div>
            </form>
          </NeuCard>
        </div>
      )}

      {/* Resolve Discrepancy Modal */}
      {resolveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <NeuCard className="w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#1A202C]">
                  Resolve Discrepancy Hold
                </h2>
                <p className="text-sm text-slate-600">{resolveTarget.unitCode}</p>
              </div>
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#1A202C] cursor-pointer"
                aria-label="Close resolution dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleResolveDiscrepancy} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Decision
                </label>
                <select
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm text-[#1A202C]"
                  value={resolutionChoice}
                  onChange={(e) =>
                    setResolutionChoice(e.target.value as 'CLEARED' | 'QUARANTINED')
                  }
                >
                  <option value="CLEARED">Clear Hold → Return to Inventory (CP2)</option>
                  <option value="QUARANTINED">Keep Quarantined on Hold</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Audit Justification (required)
                </label>
                <NeuTextarea
                  rows={3}
                  minLength={5}
                  required
                  placeholder="Document inspection findings before clearing or quarantining..."
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2">
                <NeuButton type="button" onClick={() => setResolveTarget(null)}>
                  Cancel
                </NeuButton>
                <NeuButton type="submit" variant="primary" disabled={resolving}>
                  {resolving ? 'Saving...' : 'Submit Decision'}
                </NeuButton>
              </div>
            </form>
          </NeuCard>
        </div>
      )}

      {/* Ledger Drawer */}
      {ledgerUnitId && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-xl bg-[#EAECEF] h-full overflow-y-auto p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h2 className="font-display text-xl font-bold text-[#1A202C]">
                  Unit Custody Ledger
                </h2>
                {ledgerMeta && (
                  <p className="text-sm text-slate-600 mt-0.5">
                    {ledgerMeta.unitCode} · {ledgerMeta.productName}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLedgerUnitId(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#1A202C] cursor-pointer"
                aria-label="Close ledger drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {ledgerLoading ? (
              <div className="space-y-3">
                <SkeletonBlock className="h-16" />
                <SkeletonBlock className="h-28" />
                <SkeletonBlock className="h-28" />
              </div>
            ) : (
              <div className="space-y-4">
                {ledgerIntegrity && (
                  <NeuCard
                    className={`p-4 flex items-start gap-3 ${
                      ledgerIntegrity.valid
                        ? 'border border-emerald-200'
                        : 'border border-red-300'
                    }`}
                  >
                    {ledgerIntegrity.valid ? (
                      <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                    )}
                    <div className="text-sm">
                      <div className="font-semibold text-[#1A202C]">
                        SHA-256 Chain Integrity:{' '}
                        <span
                          className={
                            ledgerIntegrity.valid ? 'text-[#059669]' : 'text-[#DC2626]'
                          }
                        >
                          {ledgerIntegrity.valid ? 'Valid' : 'Tampered'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {ledgerIntegrity.valid
                          ? `Verified ${ledgerEvents.length} append-only custody event(s).`
                          : ledgerIntegrity.reason}
                      </p>
                    </div>
                  </NeuCard>
                )}

                {ledgerEvents.length === 0 ? (
                  <EmptyState
                    icon={<History className="w-6 h-6" />}
                    title="No handover events yet"
                    description="This unit has not been transitioned past its initial factory state."
                  />
                ) : (
                  <div className="space-y-3">
                    {ledgerEvents.map((ev, index) => (
                      <NeuCard key={ev.id} className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#1A202C]">
                            #{index + 1} · {ev.eventType.replace(/_/g, ' ')}
                          </span>
                          <span className="text-xs text-slate-500">{ev.actorRole}</span>
                        </div>
                        <div className="text-xs text-slate-600">
                          {ev.fromStage || 'GENESIS'} → <strong>{ev.toStage}</strong>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                          <span>By {ev.actorName}</span>
                          <span>QR: {ev.qrCheckPassed ? 'Verified' : 'Not Verified'}</span>
                          <span>Seal: {ev.sealCheckStatus}</span>
                        </div>
                        {ev.notes && <p className="text-xs text-slate-700">{ev.notes}</p>}
                        <div className="text-[11px] font-mono text-slate-500 break-all pt-1 border-t border-slate-200/80">
                          <div>Hash: {ev.eventHash}</div>
                          <div>Prev: {ev.prevEventHash}</div>
                        </div>
                      </NeuCard>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
