/**
 * Phase 0 TDD Security Spec Verification Cases
 * Run against Firebase Rules Unit Testing / Emulator when locally configured.
 */

export const DIRTY_DOZEN_SECURITY_CASES = [
  {
    name: '01. Cross-User Profile Read',
    collection: 'users/userA',
    operation: 'get',
    actorUid: 'userB',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '02. Unverified Email Write',
    collection: 'conversations/conv_1',
    operation: 'create',
    actorUid: 'userA',
    emailVerified: false,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '03. Identity Spoofing on Create',
    collection: 'memories/mem_1',
    operation: 'create',
    actorUid: 'userA',
    payload: { memoryId: 'mem_1', userId: 'userB', memoryType: 'fact', content: 'spoof', importance: 5 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '04. Shadow Field Injection',
    collection: 'conversations/conv_1',
    operation: 'create',
    actorUid: 'userA',
    payload: { conversationId: 'conv_1', userId: 'userA', title: 'Test', conversationStatus: 'active', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '05. Path Variable Poisoning',
    collection: 'memories/invalid$id!@#',
    operation: 'create',
    actorUid: 'userA',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '06. Orphan Message Write',
    collection: 'conversations/missing_conv/messages/msg_1',
    operation: 'create',
    actorUid: 'userA',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '07. Cross-Tenant Message Write',
    collection: 'conversations/userA_conv/messages/msg_1',
    operation: 'create',
    actorUid: 'userB',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '08. Client Timestamp Forgery',
    collection: 'memories/mem_2',
    operation: 'create',
    actorUid: 'userA',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '09. Immutable Owner Tampering',
    collection: 'tasks/task_1',
    operation: 'update',
    actorUid: 'userA',
    payload: { userId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Terminal Task Mutation',
    collection: 'tasks/completed_task',
    operation: 'update',
    actorUid: 'userA',
    payload: { status: 'running' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Unbounded Vector Exhaustion',
    collection: 'knowledge_chunks/chunk_1',
    operation: 'create',
    actorUid: 'userA',
    payload: { embeddingLength: 5000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Blanket List Query Scraping',
    collection: 'memories',
    operation: 'list',
    actorUid: 'userA',
    queryFilter: 'none',
    expected: 'PERMISSION_DENIED',
  },
] as const;
