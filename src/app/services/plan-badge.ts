/**
 * Partner subscription plan shown on chef/vendor cards. Only paid plans get a badge;
 * free plans aren't advertised to customers.
 * The backend already lists partners on higher plans first (`plan_rank`).
 */
export interface PartnerPlan {
  name: string;
  theme: string;
  rank: number;
}

// Full class names so Tailwind keeps them.
const BADGE: Record<string, string> = {
  slate: 'bg-gradient-to-r from-slate-600 to-slate-800 text-white',
  blue: 'bg-gradient-to-r from-sky-500 to-blue-700 text-white',
  emerald: 'bg-gradient-to-r from-emerald-500 to-teal-700 text-white',
  orange: 'bg-gradient-to-r from-orange-500 to-red-600 text-white',
  purple: 'bg-gradient-to-r from-violet-500 to-purple-700 text-white',
  gold: 'bg-gradient-to-r from-amber-400 to-yellow-600 text-white',
};

export function partnerPlan(row: any): PartnerPlan | null {
  const s = row?.subscription;
  if (!s || !s.is_paid) return null;
  return { name: s.name, theme: s.theme, rank: Number(s.priority) || 0 };
}

export function planRank(row: any): number {
  const r = Number(row?.plan_rank);
  return Number.isFinite(r) ? r : -1;
}

export function planBadgeClass(plan: PartnerPlan | null): string {
  return plan ? (BADGE[plan.theme] || BADGE['slate']) : '';
}
