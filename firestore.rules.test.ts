/**
 * Security Rule Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for @firebase/rules-unit-testing against Firebase Emulator.
 */
export interface DirtyDozenTestCase {
  id: number;
  name: string;
  collection: string;
  actorUid: string;
  emailVerified: boolean;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  targetDocPath: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Profile Create',
    collection: 'publicProfiles',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'create',
    targetDocPath: 'publicProfiles/victim_uid',
    payload: { uid: 'victim_uid', username: 'Spoofer', level: 1 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Ghost Field Injection on Profile Update',
    collection: 'publicProfiles',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'update',
    targetDocPath: 'publicProfiles/attacker_uid',
    payload: { isAdmin: true, onlineStatus: 'online' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Oversized ID Poisoning',
    collection: 'matches',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'create',
    targetDocPath: `matches/${'a'.repeat(140)}`,
    payload: { matchId: 'a'.repeat(140), ownerId: 'attacker_uid' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'PII Read Leak on Private Account',
    collection: 'users/private',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'get',
    targetDocPath: 'users/victim_uid/private/account',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client Timestamp Forgery on Match Create',
    collection: 'matches',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'create',
    targetDocPath: 'matches/match_forged',
    payload: { matchId: 'match_forged', ownerId: 'attacker_uid', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Stat Tampering via Match Update',
    collection: 'matches',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'update',
    targetDocPath: 'matches/match_1',
    payload: { eliminations: 99 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unverified Email Write',
    collection: 'publicProfiles',
    actorUid: 'attacker_uid',
    emailVerified: false,
    operation: 'create',
    targetDocPath: 'publicProfiles/attacker_uid',
    payload: { uid: 'attacker_uid', username: 'Unverified' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Friend Request Impersonation',
    collection: 'friendRequests',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'create',
    targetDocPath: 'friendRequests/req_spoof',
    payload: { fromUid: 'victim_uid', toUid: 'target_uid', status: 'pending' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Friend Request Immediate Accepted Creation',
    collection: 'friendRequests',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'create',
    targetDocPath: 'friendRequests/req_auto',
    payload: { fromUid: 'attacker_uid', toUid: 'victim_uid', status: 'accepted' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Friend Request Sender Self-Acceptance',
    collection: 'friendRequests',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'update',
    targetDocPath: 'friendRequests/req_pending',
    payload: { status: 'accepted' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal State Re-open on Friend Request',
    collection: 'friendRequests',
    actorUid: 'victim_uid',
    emailVerified: true,
    operation: 'update',
    targetDocPath: 'friendRequests/req_declined',
    payload: { status: 'pending' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unbounded Array Poisoning on Private Account',
    collection: 'users/private',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'update',
    targetDocPath: 'users/attacker_uid/private/account',
    payload: { unlockedItems: Array.from({ length: 120 }, (_, i) => `item_${i}`) },
    expectedResult: 'PERMISSION_DENIED',
  },
];
