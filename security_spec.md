# Bouni Call — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document across all collections belongs strictly to one authenticated, email-verified user (`userId == request.auth.uid`).
2. User profiles (`/users/{userId}`) contain PII (`email`, `name`, `profileImage`) and may only be read or written by the matching owner. Users cannot escalate `subscriptionPlan` or inject unvalidated fields.
3. Conversation messages (`/conversations/{conversationId}/messages/{messageId}`) require the parent conversation to exist and be owned by `request.auth.uid` (Master Gate).
4. Document IDs in path variables must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. Server-side timestamps (`createdAt`, `updatedAt`, `timestamp`) are strictly enforced via `request.time`.
6. Once an `AgentTask` reaches a terminal status (`completed`, `failed`, `cancelled`), no further updates are permitted.
7. List queries on top-level collections (`conversations`, `memories`, `documents`, `knowledge_chunks`, `tasks`, `activity_logs`, `integrations`, `embed_configs`) strictly enforce `resource.data.userId == request.auth.uid`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Cross-User Profile Read**: User B calls `get(/users/userA)`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/conversations/conv1`.
3. **Identity Spoofing on Create**: User A creates `/memories/m1` with `userId: "userB"`.
4. **Shadow Field Injection**: User A creates `/conversations/conv1` with an unexpected `isAdmin: true` ghost field.
5. **Path Variable Poisoning**: User A attempts `set(/memories/bad$id..//, ...)` or >128 char ID.
6. **Orphan Message Write**: User A creates `/conversations/nonexistent/messages/msg1`.
7. **Cross-Tenant Message Write**: User B creates `/conversations/userAConv/messages/msg1` even with `userId: "userB"`.
8. **Client Timestamp Forgery**: User A creates `/memories/m1` with `createdAt: Timestamp(2020-01-01)`.
9. **Immutable Owner Tampering**: User A updates `/tasks/t1` attempting to change `userId` or `createdAt`.
10. **Terminal Task Mutation**: User A updates `/tasks/t1` when existing `status == "completed"`.
11. **Unbounded Array / Resource Exhaustion**: User A creates `/knowledge_chunks/c1` with `embedding.size() > 3072` or `content.size() > 8000`.
12. **Blanket List Query Scraping**: User A queries `/memories` without filtering by `userId == request.auth.uid`.
