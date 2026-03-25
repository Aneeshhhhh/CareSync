import { Complaint } from '@/types/complaint';

export const SEVERITY_RANK = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
} as const;

type SeverityLevel = keyof typeof SEVERITY_RANK;

export const getSeverityColorClasses = (severity: string) => {
    const s = severity?.toLowerCase() as SeverityLevel;

    switch (s) {
        case 'critical':
            return {
                text: 'text-red-700',
                bg: 'bg-red-50',
                border: 'border-red-200',
                dot: 'bg-red-600',
                accent: 'border-l-red-600'
            };
        case 'high':
            return {
                text: 'text-orange-700',
                bg: 'bg-orange-50',
                border: 'border-orange-200',
                dot: 'bg-orange-500',
                accent: 'border-l-orange-500'
            };
        case 'medium':
            return {
                text: 'text-yellow-700',
                bg: 'bg-yellow-50',
                border: 'border-yellow-200',
                dot: 'bg-yellow-500',
                accent: 'border-l-yellow-500'
            };
        case 'low':
        default:
            return {
                text: 'text-slate-600',
                bg: 'bg-slate-100',
                border: 'border-slate-200',
                dot: 'bg-slate-500',
                accent: 'border-l-slate-400'
            };
    }
};

/**
 * Sorts active complaints (To Do, In Progress) first by Severity (Descending), then by Age (Oldest first).
 * Deterministic ordering.
 */
export const compareActiveComplaints = (a: Complaint, b: Complaint) => {
    // 1. Escalation Level (Descending: L3 -> L2 -> L1 -> L0)
    const escA = a.escalationLevel ?? 0;
    const escB = b.escalationLevel ?? 0;
    if (escA !== escB) {
        return escB - escA;
    }

    const rankA = SEVERITY_RANK[a.severity as SeverityLevel] || 0;
    const rankB = SEVERITY_RANK[b.severity as SeverityLevel] || 0;

    // 2. Severity (Descending)
    if (rankA !== rankB) {
        return rankB - rankA;
    }

    // 3. Age (Older first -> Ascending createdAt)
    const timeA = new Date(a.createdAt).getTime();
    const timeB = new Date(b.createdAt).getTime();

    return timeA - timeB;
};

/**
 * Sorts resolved complaints strictly by resolution time (most recently resolved first).
 * Ignores severity.
 */
export const compareResolvedComplaints = (a: Complaint, b: Complaint) => {
    // Using updatedAt as proxy for resolution time as per current implementation
    const timeA = new Date(a.updatedAt).getTime();
    const timeB = new Date(b.updatedAt).getTime();

    return timeB - timeA;
};
