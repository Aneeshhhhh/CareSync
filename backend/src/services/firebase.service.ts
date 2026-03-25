import admin from 'firebase-admin';
import {
  Complaint,
  ComplaintStatus,
  AuditEntry,
  EscalationEvent,
  TimelineEvent,
  TimelineEventType,
} from '../types/complaint.js';

let db: FirebaseFirestore.Firestore;

export function initializeFirebase() {
  if (admin.apps.length) {
    db = admin.firestore();
    return db;
  }

  const projectId = process.env.GOOGLE_CLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;

  let credential;

  // Option 1: Base64-encoded service account JSON (for Railway/cloud deployments)
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const serviceAccountJson = Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf-8');
      const serviceAccount = JSON.parse(serviceAccountJson);
      credential = admin.credential.cert(serviceAccount);
      console.log('✅ Firebase initialized with FIREBASE_SERVICE_ACCOUNT env var');
    } catch (e) {
      console.error('❌ Failed to parse FIREBASE_SERVICE_ACCOUNT:', e);
      throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT env var');
    }
  }
  // Option 2: Application default credentials (for local dev with GOOGLE_APPLICATION_CREDENTIALS file)
  else {
    credential = admin.credential.applicationDefault();
    console.log('✅ Firebase initialized with application default credentials');
  }

  admin.initializeApp({
    credential,
    projectId,
  });

  db = admin.firestore();
  return db;
}

export class FirebaseService {
  /**
   * Create a new complaint in Firestore
   */
  async createComplaint(complaint: Complaint): Promise<Complaint> {
    const docRef = db.collection('complaints').doc(complaint.id);
    const firestoreData: Record<string, any> = {
      ...complaint,
      createdAt: admin.firestore.Timestamp.fromDate(complaint.createdAt),
      updatedAt: admin.firestore.Timestamp.fromDate(complaint.updatedAt),
      // Required lifecycle fields
      department: complaint.department ?? complaint.assignedDepartment,
      escalationHistory: complaint.escalationHistory.map(e => ({
        ...e,
        timestamp: admin.firestore.Timestamp.fromDate(e.timestamp),
      })),
      auditLog: complaint.auditLog.map(entry => ({
        ...entry,
        timestamp: admin.firestore.Timestamp.fromDate(entry.timestamp),
      })),
    };

    // Remove undefined fields to prevent Firestore errors
    Object.keys(firestoreData).forEach(key => {
      if (firestoreData[key] === undefined) {
        delete firestoreData[key];
      }
    });

    // 🔥 DEFENSIVE: Hard delete legacy SLA fields to prevent leaks
    delete firestoreData.slaHours;
    delete firestoreData.slaDeadline;
    delete firestoreData.expectedResolutionTime;

    await docRef.set(firestoreData);

    // Seed initial timeline from audit log (and ensure submit/analyze are represented)
    const timeline = db.collection('complaints').doc(complaint.id).collection('timeline');
    const baseEvents: TimelineEvent[] = [
      {
        type: 'citizen',
        action: 'submitted',
        message: 'Complaint submitted by citizen.',
        timestamp: complaint.createdAt,
      },
      {
        type: 'system',
        action: 'analyzed',
        message: `Complaint analyzed (fallback classification in demo mode). Dept: ${firestoreData.department}.`,
        timestamp: complaint.createdAt,
      },
    ];
    const batch = db.batch();
    for (const ev of baseEvents) {
      const evRef = timeline.doc();
      batch.set(evRef, {
        ...ev,
        timestamp: admin.firestore.Timestamp.fromDate(ev.timestamp),
      });
    }
    await batch.commit();
    return complaint;
  }

  /**
   * Get complaint by ID
   */
  async getComplaint(complaintId: string): Promise<Complaint | null> {
    const doc = await db.collection('complaints').doc(complaintId).get();
    if (!doc.exists) return null;

    const data = doc.data()!;
    return this.firestoreToComplaint(data);
  }

  /**
   * Timeline: append an event (required for explainability)
   */
  async appendTimelineEvent(
    complaintId: string,
    event: { type: TimelineEventType; action: string; message: string; timestamp?: Date }
  ): Promise<void> {
    const timestamp = event.timestamp ?? new Date();
    await db
      .collection('complaints')
      .doc(complaintId)
      .collection('timeline')
      .add({
        type: event.type,
        action: event.action,
        message: event.message,
        timestamp: admin.firestore.Timestamp.fromDate(timestamp),
      });
  }

  /**
   * Timeline: get events in chronological order
   */
  async getTimeline(complaintId: string): Promise<TimelineEvent[]> {
    const snap = await db
      .collection('complaints')
      .doc(complaintId)
      .collection('timeline')
      .orderBy('timestamp', 'asc')
      .get();

    return snap.docs.map((d) => ({
      ...(d.data() as any),
      timestamp: (d.data() as any).timestamp?.toDate?.() || new Date((d.data() as any).timestamp),
    })) as TimelineEvent[];
  }

  /**
   * Get all active complaints that may need escalation
   */
  async getAllActiveComplaints(): Promise<Complaint[]> {
    const snapshot = await db
      .collection('complaints')
      .where('status', 'in', ['assigned', 'acknowledged', 'in_progress', 'on_hold'])
      .orderBy('createdAt', 'desc')
      .get();

    return snapshot.docs.map(doc => this.firestoreToComplaint(doc.data()!));
  }

  /**
   * Get all complaints for a citizen
   */
  async getComplaintsByCitizen(citizenId: string): Promise<Complaint[]> {
    console.log('🔍 Firestore query - citizenId:', citizenId);
    try {
      const snapshot = await db
        .collection('complaints')
        .where('citizenId', '==', citizenId)
        .get();

      console.log('🔍 Firestore query returned', snapshot.docs.length, 'documents');
      if (snapshot.docs.length > 0) {
        console.log('🔍 First doc citizenId:', snapshot.docs[0].data().citizenId);
      }

      return snapshot.docs.map(doc => this.firestoreToComplaint(doc.data()!));
    } catch (err: any) {
      console.error('❌ Firestore query failed for citizenId', citizenId, err?.stack || err);
      throw err;
    }
  }

  /**
   * Get all complaints assigned to an official
   */
  async getComplaintsByOfficial(officialId: string): Promise<Complaint[]> {
    const snapshot = await db
      .collection('complaints')
      .where('assignedOfficialId', '==', officialId)
      .orderBy('createdAt', 'desc')
      .get();

    return snapshot.docs.map(doc => this.firestoreToComplaint(doc.data()!));
  }

  /**
   * Get complaints by department
   */
  async getComplaintsByDepartment(department: string): Promise<Complaint[]> {
    const snapshot = await db
      .collection('complaints')
      .where('assignedDepartment', '==', department)
      .orderBy('priority', 'desc')
      .get();

    return snapshot.docs.map(doc => this.firestoreToComplaint(doc.data()!));
  }

  /**
   * Update complaint status and add audit entry
   */
  async updateComplaintStatus(
    complaintId: string,
    newStatus: ComplaintStatus,
    actor: 'system' | 'citizen' | 'official',
    details?: Record<string, any>
  ): Promise<Complaint> {
    const complaint = await this.getComplaint(complaintId);
    if (!complaint) throw new Error('Complaint not found');

    const auditEntry: AuditEntry = {
      timestamp: new Date(),
      action: `Status changed from ${complaint.status} to ${newStatus}`,
      actor,
      details,
    };

    complaint.status = newStatus;
    complaint.updatedAt = new Date();
    complaint.auditLog.push(auditEntry);

    await this.updateComplaint(complaintId, {
      status: newStatus,
      updatedAt: new Date(),
      auditLog: complaint.auditLog,
    });

    await this.appendTimelineEvent(complaintId, {
      type: actor,
      action: 'status_change',
      message: `Status changed from ${complaint.status} to ${newStatus}.`,
      timestamp: auditEntry.timestamp,
    });

    return complaint;
  }

  /**
   * Add escalation event
   */
  async escalateComplaint(
    complaintId: string,
    reason: string,
    escalatedTo?: string
  ): Promise<Complaint> {
    const complaint = await this.getComplaint(complaintId);
    if (!complaint) throw new Error('Complaint not found');

    const nextLevel = Math.min(complaint.escalationLevel + 1, 3) as 0 | 1 | 2 | 3;

    const escalationEvent: EscalationEvent = {
      timestamp: new Date(),
      level: nextLevel,
      reason,
      escalatedTo,
    };

    complaint.escalationLevel = nextLevel;
    complaint.escalationHistory.push(escalationEvent);
    complaint.updatedAt = new Date();

    const auditEntry: AuditEntry = {
      timestamp: new Date(),
      action: `Escalated to level ${nextLevel}`,
      actor: 'system',
      details: { reason },
    };
    complaint.auditLog.push(auditEntry);

    await this.updateComplaint(complaintId, {
      escalationLevel: nextLevel,
      escalationHistory: complaint.escalationHistory,
      updatedAt: new Date(),
      auditLog: complaint.auditLog,
    });

    await this.appendTimelineEvent(complaintId, {
      type: 'system',
      action: 'escalated',
      message: reason,
      timestamp: new Date(),
    });

    return complaint;
  }

  /**
   * Public update (wrapper) for complaint partial fields.
   * Keeps legacy behavior but allows other services to patch required fields.
   */
  async updateComplaintFields(complaintId: string, updates: Partial<Complaint>): Promise<void> {
    await this.updateComplaint(complaintId, updates);
  }

  /**
   * Generic update for complaint
   */
  private async updateComplaint(
    complaintId: string,
    updates: Partial<Complaint>
  ): Promise<void> {
    const docRef = db.collection('complaints').doc(complaintId);

    const firestoreUpdates: Record<string, any> = {};

    for (const [key, value] of Object.entries(updates)) {
      if (value instanceof Date) {
        firestoreUpdates[key] = admin.firestore.Timestamp.fromDate(value);
      } else if (key === 'escalationHistory' && Array.isArray(value)) {
        firestoreUpdates[key] = value.map(e => ({
          ...e,
          timestamp: admin.firestore.Timestamp.fromDate(e.timestamp),
        }));
      } else if (key === 'auditLog' && Array.isArray(value)) {
        firestoreUpdates[key] = value.map(entry => ({
          ...entry,
          timestamp: admin.firestore.Timestamp.fromDate(entry.timestamp),
        }));
      } else {
        firestoreUpdates[key] = value;
      }
    }

    await docRef.update(firestoreUpdates);
  }

  /**
   * Reward type for tracking
   */
  static REWARD_TYPES = {
    IN_PROGRESS: 'in_progress',
    RESOLVED: 'resolved',
    BONUS_FAST: 'bonus_fast',
    BONUS_NO_ESCALATION: 'bonus_no_escalation',
  } as const;

  /**
   * Level thresholds for gamification
   */
  static LEVEL_THRESHOLDS = [
    { level: 1, name: 'Newcomer', minPoints: 0 },
    { level: 2, name: 'Active Reporter', minPoints: 100 },
    { level: 3, name: 'Community Helper', minPoints: 500 },
    { level: 4, name: 'Civic Champion', minPoints: 2000 },
    { level: 5, name: 'City Hero', minPoints: 5000 },
  ];

  /**
   * Award currency to a citizen for complaint progress
   */
  async awardCurrency(
    citizenId: string,
    amount: number,
    reason: string,
    complaintId?: string,
    rewardType: string = 'resolved'
  ): Promise<void> {
    const userRef = db.collection('users').doc(citizenId);

    // Use set with merge to create user if doesn't exist
    await userRef.set({
      currency: admin.firestore.FieldValue.increment(amount),
      lastCurrencyUpdate: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Log to rewards history with detailed tracking
    await db.collection('rewards_history').add({
      userId: citizenId,
      amount,
      type: rewardType,
      reason,
      complaintId: complaintId || null,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  /**
   * Get user's current currency balance
   */
  async getUserCurrency(userId: string): Promise<number> {
    const userRef = db.collection('users').doc(userId);
    const doc = await userRef.get();
    return doc.data()?.currency ?? 0;
  }

  /**
   * Get user's rewards history with pagination
   */
  async getRewardsHistory(userId: string, limit: number = 50): Promise<{
    history: Array<{
      id: string;
      amount: number;
      type: string;
      reason: string;
      complaintId: string | null;
      timestamp: Date;
    }>;
    total: number;
  }> {
    const snapshot = await db
      .collection('rewards_history')
      .where('userId', '==', userId)
      .orderBy('timestamp', 'desc')
      .limit(limit)
      .get();

    const history = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        amount: data.amount,
        type: data.type,
        reason: data.reason,
        complaintId: data.complaintId || null,
        timestamp: data.timestamp?.toDate() || new Date(),
      };
    });

    // Get total count
    const countSnapshot = await db
      .collection('rewards_history')
      .where('userId', '==', userId)
      .count()
      .get();

    const total = countSnapshot.data().count;

    return { history, total };
  }

  /**
   * Get user's rewards summary with level info
   */
  async getRewardsSummary(userId: string): Promise<{
    total: number;
    level: number;
    levelName: string;
    levelProgress: number;
    nextLevelAt: number;
    transactionCount: number;
    thisMonth: number;
    streak: number;
  }> {
    // Get total currency
    const total = await this.getUserCurrency(userId);

    // Calculate level
    const levels = FirebaseService.LEVEL_THRESHOLDS;
    let currentLevel = levels[0];
    let nextLevel = levels[1] || null;

    for (let i = levels.length - 1; i >= 0; i--) {
      if (total >= levels[i].minPoints) {
        currentLevel = levels[i];
        nextLevel = levels[i + 1] || null;
        break;
      }
    }

    // Calculate progress to next level
    const levelProgress = nextLevel
      ? Math.min(100, Math.round(((total - currentLevel.minPoints) / (nextLevel.minPoints - currentLevel.minPoints)) * 100))
      : 100;

    // Get transaction count
    const countSnapshot = await db
      .collection('rewards_history')
      .where('userId', '==', userId)
      .count()
      .get();
    const transactionCount = countSnapshot.data().count;

    // Get this month's earnings
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const monthSnapshot = await db
      .collection('rewards_history')
      .where('userId', '==', userId)
      .where('timestamp', '>=', admin.firestore.Timestamp.fromDate(startOfMonth))
      .get();

    const thisMonth = monthSnapshot.docs.reduce((sum, doc) => sum + (doc.data().amount || 0), 0);

    // Calculate streak (consecutive days with rewards)
    const recentRewards = await db
      .collection('rewards_history')
      .where('userId', '==', userId)
      .orderBy('timestamp', 'desc')
      .limit(30)
      .get();

    let streak = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const rewardDays = new Set<string>();
    recentRewards.docs.forEach(doc => {
      const ts = doc.data().timestamp?.toDate();
      if (ts) {
        const dayStr = ts.toISOString().split('T')[0];
        rewardDays.add(dayStr);
      }
    });

    // Count consecutive days from today backwards
    for (let i = 0; i < 30; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(checkDate.getDate() - i);
      const dayStr = checkDate.toISOString().split('T')[0];
      if (rewardDays.has(dayStr)) {
        streak++;
      } else if (i > 0) {
        break; // Break on first gap (skip today if no rewards yet)
      }
    }

    return {
      total,
      level: currentLevel.level,
      levelName: currentLevel.name,
      levelProgress,
      nextLevelAt: nextLevel?.minPoints || currentLevel.minPoints,
      transactionCount,
      thisMonth,
      streak,
    };
  }

  /**
   * Convert Firestore document to Complaint object
   */
  private firestoreToComplaint(data: any): Complaint {
    return {
      ...data,
      createdAt: data.createdAt?.toDate?.() || new Date(data.createdAt),
      updatedAt: data.updatedAt?.toDate?.() || new Date(data.updatedAt),
      escalationHistory: (data.escalationHistory || []).map((e: any) => ({
        ...e,
        timestamp: e.timestamp?.toDate?.() || new Date(e.timestamp),
      })),
      auditLog: (data.auditLog || []).map((entry: any) => ({
        ...entry,
        timestamp: entry.timestamp?.toDate?.() || new Date(entry.timestamp),
      })),
    } as Complaint;
  }
}

export const firebaseService = new FirebaseService();
