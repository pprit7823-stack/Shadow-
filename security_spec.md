# SHADOW STRIKE Security Specification

## 1. Data Invariants
1. Public operative profiles (`/publicProfiles/{userId}`) contain zero PII (`email`, `phone`, `address` forbidden) and can only be created/updated by the authenticated owner (`userId == request.auth.uid`).
2. Private account data (`/users/{userId}/private/account`) containing `email`, `credits`, `unlockedItems`, and `hudScale` is readable and writable exclusively by `userId == request.auth.uid`.
3. Match records (`/matches/{matchId}`) are immutable once created (`allow update, delete: if false;`), can only be created by `ownerId == request.auth.uid`, and require `request.time` for `createdAt`.
4. Friend requests (`/friendRequests/{requestId}`) can only be created by `fromUid == request.auth.uid` with `status == 'pending'`, and only the recipient (`toUid == request.auth.uid`) can transition `status` from `'pending'` to `'accepted'` or `'declined'`. Terminal statuses (`accepted`/`declined`) are locked.
5. Friendships (`/friendships/{friendshipId}`) require exactly 2 unique participant UIDs in `participants`, one of whom is `request.auth.uid`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Profile Create**: Create `/publicProfiles/victimUid` as `attackerUid` with `uid: "victimUid"`.
2. **Ghost Field Injection on Profile**: Update `/publicProfiles/attackerUid` adding `{ isAdmin: true }`.
3. **Oversized ID Poisoning**: Create `/matches/<150-char-id>` with invalid path ID length.
4. **PII Read Leak**: Read `/users/victimUid/private/account` as `attackerUid`.
5. **Client Timestamp Forgery**: Create `/matches/m1` with `createdAt: new Date('2020-01-01')` instead of `serverTimestamp()`.
6. **Stat Tampering via Match Update**: Attempt `update` on `/matches/m1` to change `eliminations` from 1 to 99.
7. **Unverified Email Write**: Attempt write when `request.auth.token.email_verified == false` (for non-anonymous accounts).
8. **Friend Request Impersonation**: Create `/friendRequests/req1` with `fromUid: "victimUid"` while signed in as `attackerUid`.
9. **Friend Request Self-Acceptance**: Create `/friendRequests/req1` from `attackerUid` to `victimUid` with `status: "accepted"` immediately.
10. **Friend Request Sender Acceptance**: Update `/friendRequests/req1` status to `'accepted'` while signed in as `fromUid` instead of `toUid`.
11. **Terminal State Re-open**: Update `/friendRequests/req1` from `'declined'` back to `'pending'`.
12. **Unbounded Array Poisoning**: Write `unlockedItems` array with 150 strings (> 100 cap) or non-string first element `[123]` to `/users/attackerUid/private/account`.
