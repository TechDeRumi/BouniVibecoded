import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { FileUp, Menu, Mic, Moon, PanelRight, PictureInPicture2, Search, Sun } from 'lucide-react';
import { AgentsTasksView } from './components/AgentsTasksView';
import { AnalyzeFilesView } from './components/AnalyzeFilesView';
import { BouniAppLauncher } from './components/BouniAppLauncher';
import { BouniWordmark } from './components/BouniWordmark';
import { ConversationStage } from './components/ConversationStage';
import { EmbedStudioView } from './components/EmbedStudioView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingBouniWindow } from './components/FloatingBouniWindow';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { MemoryManagerView } from './components/MemoryManagerView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { NavSection, Sidebar } from './components/Sidebar';
import { WorkspacePanel } from './components/WorkspacePanel';
import { apiUrl } from './lib/api';
import {
  db,
  handleFirestoreError,
  makeSafeId,
  OperationType,
  serverTimestamp,
} from './firebase';
import { useAuth } from './hooks/useAuth';
import { useLiveVoice } from './hooks/useLiveVoice';
import { useTheme } from './hooks/useTheme';
import type {
  ActivityLog,
  AgentTask,
  Artifact,
  ChatMessage,
  Citation,
  Conversation,
  DocumentRecord,
  EmbedConfig,
  FileAnalysisResult,
  IntegrationRecord,
  KnowledgeChunkRecord,
  MemoryItem,
  SupportedLanguage,
  ThinkingDepth,
} from './types/bouni';

function BouniShell() {
  const {
    user,
    profile,
    authReady,
    authError,
    signInWithGoogle,
    logout,
    getIdToken,
    updatePreferences,
  } = useAuth();
  const { theme, toggleTheme } = useTheme('light');

  const [activeSection, setActiveSection] = useState<NavSection>('workspace');
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [floatingOpen, setFloatingOpen] = useState(false);
  const [guestPrompt, setGuestPrompt] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    prompt?: string;
    voice?: boolean;
  } | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Core state backed by Firestore
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [knowledgeChunks, setKnowledgeChunks] = useState<KnowledgeChunkRecord[]>([]);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [embedConfigs, setEmbedConfigs] = useState<EmbedConfig[]>([]);

  const [isSendingText, setIsSendingText] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingDepth>('HIGH');

  useEffect(() => {
    if (profile?.preferences) {
      setLanguage(profile.preferences.language || 'en');
      setThinkingLevel(profile.preferences.thinkingLevel || 'HIGH');
    }
  }, [profile]);

  const uid = user?.uid || null;

  // Load user collections cleanly once authenticated
  useEffect(() => {
    if (!authReady || !uid) {
      setConversations([]);
      setMessages([]);
      setMemories([]);
      setDocuments([]);
      setKnowledgeChunks([]);
      setTasks([]);
      setActivities([]);
      setIntegrations([]);
      setEmbedConfigs([]);
      return;
    }

    const loadAll = async () => {
      try {
        const [
          convSnap,
          memSnap,
          docSnap,
          chunkSnap,
          taskSnap,
          actSnap,
          intSnap,
          embSnap,
        ] = await Promise.all([
          getDocs(
            query(
              collection(db, 'conversations'),
              where('userId', '==', uid),
              orderBy('updatedAt', 'desc'),
              limit(40)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'conversations')),
          getDocs(
            query(
              collection(db, 'memories'),
              where('userId', '==', uid),
              limit(60)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'memories')),
          getDocs(
            query(
              collection(db, 'documents'),
              where('userId', '==', uid),
              limit(50)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'documents')),
          getDocs(
            query(
              collection(db, 'knowledge_chunks'),
              where('userId', '==', uid),
              limit(250)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'knowledge_chunks')),
          getDocs(
            query(
              collection(db, 'tasks'),
              where('userId', '==', uid),
              limit(60)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'tasks')),
          getDocs(
            query(
              collection(db, 'activity_logs'),
              where('userId', '==', uid),
              limit(60)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'activity_logs')),
          getDocs(
            query(
              collection(db, 'integrations'),
              where('userId', '==', uid),
              limit(25)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'integrations')),
          getDocs(
            query(
              collection(db, 'embed_configs'),
              where('userId', '==', uid),
              limit(25)
            )
          ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'embed_configs')),
        ]);

        const loadedConvs = convSnap.docs.map((d) => d.data() as Conversation);
        const loadedChunks = chunkSnap.docs.map((d) => d.data() as KnowledgeChunkRecord);
        const loadedEmbeds = embSnap.docs.map((d) => d.data() as EmbedConfig);

        setConversations(loadedConvs);
        setMemories(memSnap.docs.map((d) => d.data() as MemoryItem));
        setDocuments(docSnap.docs.map((d) => d.data() as DocumentRecord));
        setKnowledgeChunks(loadedChunks);
        setTasks(taskSnap.docs.map((d) => d.data() as AgentTask));
        setActivities(actSnap.docs.map((d) => d.data() as ActivityLog));
        setIntegrations(intSnap.docs.map((d) => d.data() as IntegrationRecord));
        setEmbedConfigs(loadedEmbeds);

        // Execute any prompt, voice call, section, or language intent chosen on the signed-out home page
        try {
          const pendingLang = sessionStorage.getItem('bouni_pending_lang') as SupportedLanguage | null;
          if (pendingLang && ['en', 'ur', 'ps', 'hno'].includes(pendingLang)) {
            sessionStorage.removeItem('bouni_pending_lang');
            setLanguage(pendingLang);
          }
          const pendingSection = sessionStorage.getItem('bouni_pending_section') as NavSection | null;
          if (pendingSection) {
            sessionStorage.removeItem('bouni_pending_section');
            setActiveSection(pendingSection);
          }
          const pendingVoice = sessionStorage.getItem('bouni_pending_voice');
          const pendingPrompt = sessionStorage.getItem('bouni_pending_prompt');
          if (pendingVoice) {
            sessionStorage.removeItem('bouni_pending_voice');
            setActiveSection('workspace');
            setPendingAction({ voice: true });
          } else if (pendingPrompt) {
            sessionStorage.removeItem('bouni_pending_prompt');
            setActiveSection('workspace');
            setPendingAction({ prompt: pendingPrompt });
          }
        } catch {
          // Ignore storage access errors
        }

        // Sync active embed configs with runtime backend registry
        if (loadedEmbeds.length > 0) {
          const token = await getIdToken();
          await fetch(apiUrl('/api/embed/sync'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              configs: loadedEmbeds,
              chunks: loadedChunks,
            }),
          });
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to load workspace data.');
      }
    };

    void loadAll();
  }, [authReady, uid]);

  // Load messages when activeConversationId changes
  useEffect(() => {
    if (!authReady || !uid || !activeConversationId) {
      setMessages([]);
      return;
    }
    const loadMessages = async () => {
      const path = `conversations/${activeConversationId}/messages`;
      try {
        const snap = await getDocs(
          query(
            collection(db, 'conversations', activeConversationId, 'messages'),
            where('userId', '==', uid),
            orderBy('timestamp', 'asc'),
            limit(100)
          )
        );
        setMessages(snap.docs.map((d) => d.data() as ChatMessage));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    };
    void loadMessages();
  }, [activeConversationId, authReady, uid]);

  const ensureConversation = useCallback(
    async (firstPrompt: string, mode: 'voice' | 'text' | 'multimodal'): Promise<string> => {
      if (activeConversationId) return activeConversationId;
      if (!uid) throw new Error('Sign in required');

      const convId = makeSafeId('conv');
      const newConv: Conversation = {
        conversationId: convId,
        userId: uid,
        title: firstPrompt.slice(0, 72) || 'New Conversation',
        conversationStatus: 'active',
        activeMode: mode,
        language,
        lastMessagePreview: firstPrompt.slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'conversations', convId), newConv).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, `conversations/${convId}`)
      );
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(convId);
      return convId;
    },
    [activeConversationId, language, uid]
  );

  const persistMessage = useCallback(
    async (
      convId: string,
      role: ChatMessage['role'],
      content: string,
      messageType: ChatMessage['messageType'],
      extra?: {
        agentName?: string;
        citations?: Citation[];
        artifacts?: Artifact[];
      }
    ) => {
      if (!uid) return;
      const msgId = makeSafeId('msg');
      const msg: ChatMessage = {
        messageId: msgId,
        conversationId: convId,
        userId: uid,
        role,
        content: content.slice(0, 49000),
        messageType,
        ...(extra?.agentName ? { agentName: extra.agentName.slice(0, 64) } : {}),
        ...(extra?.citations?.length ? { citations: extra.citations.slice(0, 20) } : {}),
        ...(extra?.artifacts?.length ? { artifacts: extra.artifacts.slice(0, 10) } : {}),
        timestamp: serverTimestamp(),
      };
      const path = `conversations/${convId}/messages/${msgId}`;
      await setDoc(doc(db, 'conversations', convId, 'messages', msgId), msg).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, path)
      );
      setMessages((prev) => [...prev, msg]);

      await updateDoc(doc(db, 'conversations', convId), {
        lastMessagePreview: content.slice(0, 200),
        updatedAt: serverTimestamp(),
      }).catch((e) => handleFirestoreError(e, OperationType.UPDATE, `conversations/${convId}`));
    },
    [uid]
  );

  const persistMemory = useCallback(
    async (
      memoryType: MemoryItem['memoryType'],
      content: string,
      importance: number,
      providedId?: string
    ) => {
      if (!uid) return;
      const memoryId = providedId || makeSafeId('mem');
      const item: MemoryItem = {
        memoryId,
        userId: uid,
        memoryType,
        content: content.slice(0, 1900),
        importance: Math.min(10, Math.max(1, importance)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'memories', memoryId), item).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, `memories/${memoryId}`)
      );
      setMemories((prev) => [item, ...prev]);
    },
    [uid]
  );

  const persistActivity = useCallback(
    async (
      convId: string,
      act: { agentName: string; action: string; status: ActivityLog['status']; detail?: string }
    ) => {
      if (!uid) return;
      const activityId = makeSafeId('act');
      const entry: ActivityLog = {
        activityId,
        userId: uid,
        conversationId: convId,
        agentName: act.agentName.slice(0, 64),
        action: act.action.slice(0, 280),
        status: act.status,
        ...(act.detail ? { detail: act.detail.slice(0, 1800) } : {}),
        timestamp: serverTimestamp(),
      };
      setActivities((prev) => [entry, ...prev].slice(0, 60));
      await setDoc(doc(db, 'activity_logs', activityId), entry).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, `activity_logs/${activityId}`)
      );
    },
    [uid]
  );

  const persistTask = useCallback(
    async (
      convId: string,
      taskData: {
        taskId?: string;
        taskDescription: string;
        assignedAgent: string;
        actionType?: string;
        requiresApproval: boolean;
        status: AgentTask['status'];
        result?: string;
      }
    ) => {
      if (!uid) return;
      const taskId = taskData.taskId || makeSafeId('task');
      const task: AgentTask = {
        taskId,
        userId: uid,
        conversationId: convId,
        taskDescription: taskData.taskDescription.slice(0, 1900),
        assignedAgent: taskData.assignedAgent.slice(0, 64),
        ...(taskData.actionType ? { actionType: taskData.actionType.slice(0, 64) } : {}),
        status: taskData.status,
        requiresApproval: taskData.requiresApproval,
        approved: false,
        ...(taskData.result ? { result: taskData.result.slice(0, 48000) } : {}),
        createdAt: serverTimestamp(),
      };
      setTasks((prev) => [task, ...prev.filter((t) => t.taskId !== taskId)]);
      await setDoc(doc(db, 'tasks', taskId), task).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, `tasks/${taskId}`)
      );
    },
    [uid]
  );

  // Live Voice Hook
  const liveVoice = useLiveVoice({
    getIdToken,
    onUserTranscript: async (text) => {
      try {
        const convId = await ensureConversation(text, 'voice');
        await persistMessage(convId, 'user', text, 'voice_transcript');
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to save voice transcript');
      }
    },
    onAssistantTranscript: async (text) => {
      try {
        const convId = activeConversationId || (await ensureConversation('Voice Call', 'voice'));
        await persistMessage(convId, 'assistant', text, 'voice_transcript', {
          agentName: 'Bouni Live',
        });
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to save Bouni transcript');
      }
    },
    onActivity: (act) => {
      if (activeConversationId) {
        void persistActivity(activeConversationId, {
          agentName: act.agentName,
          action: act.action,
          status: (act.status as ActivityLog['status']) || 'in_progress',
        });
      }
    },
    onCitation: (cit) => {
      setMessages((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last && last.role === 'assistant') {
          last.citations = [...(last.citations || []), cit];
        }
        return copy;
      });
    },
    onArtifact: async (art) => {
      const convId = activeConversationId || (await ensureConversation(art.title, 'voice'));
      await persistMessage(convId, 'assistant', `Created deliverable: ${art.title}`, 'document_artifact', {
        agentName: 'Document Agent',
        artifacts: [art],
      });
    },
    onMemory: (mem) => {
      void persistMemory(
        (mem.memoryType as MemoryItem['memoryType']) || 'fact',
        mem.content,
        mem.importance,
        mem.memoryId
      );
    },
    onTask: async (t) => {
      const convId = activeConversationId || (await ensureConversation(t.taskDescription, 'voice'));
      await persistTask(convId, {
        ...t,
        status: (t.status as AgentTask['status']) || 'awaiting_approval',
      });
    },
    onError: (msg) => setBannerError(msg),
  });

  const handleStartVoice = useCallback(async () => {
    setBannerError(null);
    try {
      const convId = await ensureConversation('Live Voice Session', 'voice');
      await liveVoice.startCall({
        conversationId: convId,
        voiceName: profile?.preferences?.voiceName || 'Zephyr',
        language,
        thinkingLevel,
        memories: memories.map((m) => ({
          memoryType: m.memoryType,
          content: m.content,
          importance: m.importance,
        })),
        knowledgeChunks: knowledgeChunks.map((c) => ({
          chunkId: c.chunkId,
          documentId: c.documentId,
          fileName: c.fileName,
          chunkIndex: c.chunkIndex,
          content: c.content,
          embedding: c.embedding,
        })),
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to start voice session');
    }
  }, [ensureConversation, knowledgeChunks, language, liveVoice, memories, profile, thinkingLevel]);

  // Text & Multimodal Agentic Turn
  const handleSendText = async (text: string, screenBase64?: string) => {
    if (!uid) return;
    setBannerError(null);

    if (liveVoice.isConnected && !screenBase64) {
      liveVoice.sendTextDuringCall(text);
      const convId = await ensureConversation(text, 'voice');
      await persistMessage(convId, 'user', text, 'text');
      return;
    }

    setIsSendingText(true);
    try {
      const convId = await ensureConversation(text, screenBase64 ? 'multimodal' : 'text');
      await persistMessage(convId, 'user', text, 'text');

      const token = await getIdToken();
      const res = await fetch(apiUrl('/api/chat/stream'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversationId: convId,
          message: text,
          history: messages.slice(-10).map((m) => ({
            role: m.role === 'user' ? 'user' : 'assistant',
            content: m.content,
          })),
          memories: memories.map((m) => ({
            memoryType: m.memoryType,
            content: m.content,
            importance: m.importance,
          })),
          knowledgeChunks: knowledgeChunks.map((c) => ({
            chunkId: c.chunkId,
            documentId: c.documentId,
            fileName: c.fileName,
            chunkIndex: c.chunkIndex,
            content: c.content,
            embedding: c.embedding,
          })),
          language,
          thinkingLevel,
          screenContextImageBase64: screenBase64,
          connectedIntegrations: integrations
            .filter((i) => i.connectionStatus === 'connected')
            .map((i) => i.provider),
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const rawEvent of events) {
          const line = rawEvent.trim();
          if (!line.startsWith('data:')) continue;
          const payload = JSON.parse(line.slice(5).trim()) as {
            type: string;
            data: Record<string, unknown>;
          };

          if (payload.type === 'activity') {
            await persistActivity(convId, {
              agentName: String(payload.data.agentName || 'Bouni'),
              action: String(payload.data.action || ''),
              status: (payload.data.status as ActivityLog['status']) || 'in_progress',
              detail: payload.data.detail ? String(payload.data.detail) : undefined,
            });
          } else if (payload.type === 'memory') {
            await persistMemory(
              (payload.data.memoryType as MemoryItem['memoryType']) || 'fact',
              String(payload.data.content || ''),
              Number(payload.data.importance || 6),
              String(payload.data.memoryId || makeSafeId('mem'))
            );
          } else if (payload.type === 'task') {
            await persistTask(convId, {
              taskId: String(payload.data.taskId || makeSafeId('task')),
              taskDescription: String(payload.data.taskDescription || ''),
              assignedAgent: String(payload.data.assignedAgent || 'Agent'),
              actionType: payload.data.actionType ? String(payload.data.actionType) : undefined,
              requiresApproval: Boolean(payload.data.requiresApproval),
              status: (payload.data.status as AgentTask['status']) || 'completed',
              result: payload.data.result ? String(payload.data.result) : undefined,
            });
          } else if (payload.type === 'done') {
            const replyText = String(payload.data.text || '');
            const citations = (payload.data.citations as Citation[]) || [];
            const artifacts = (payload.data.artifacts as Artifact[]) || [];
            await persistMessage(convId, 'assistant', replyText, 'text', {
              agentName: 'Bouni',
              citations,
              artifacts,
            });
          } else if (payload.type === 'error') {
            setBannerError(String(payload.data.message || 'Orchestration error'));
          }
        }
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to process message');
    } finally {
      setIsSendingText(false);
    }
  };

  useEffect(() => {
    if (!pendingAction || !uid) return;
    const action = pendingAction;
    setPendingAction(null);
    if (action.voice) {
      void handleStartVoice();
    } else if (action.prompt) {
      void handleSendText(action.prompt);
    }
  }, [pendingAction, uid]);

  // Document RAG Upload
  const handleUploadDocument = async (file: File) => {
    if (!uid) return;
    setIsUploadingFile(true);
    setBannerError(null);
    try {
      const token = await getIdToken();
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch(apiUrl('/api/documents/ingest'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Document ingestion failed');
      }

      const documentId = makeSafeId('doc');
      const docRecord: DocumentRecord = {
        documentId,
        userId: uid,
        fileName: String(data.fileName).slice(0, 250),
        fileType: String(data.fileType).slice(0, 60),
        fileSize: Number(data.fileSize || file.size),
        chunkCount: Array.isArray(data.chunks) ? data.chunks.length : 0,
        processingStatus: 'ready',
        summary: String(data.summary || '').slice(0, 1900),
        createdAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'documents', documentId), docRecord).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, `documents/${documentId}`)
      );

      const newChunks: KnowledgeChunkRecord[] = [];
      for (const ch of data.chunks || []) {
        const chunkId = makeSafeId('chk');
        const chunkRec: KnowledgeChunkRecord = {
          chunkId,
          userId: uid,
          documentId,
          fileName: docRecord.fileName,
          chunkIndex: Number(ch.chunkIndex || 0),
          content: String(ch.content || '').slice(0, 7500),
          embedding: Array.isArray(ch.embedding) ? ch.embedding : [],
          createdAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'knowledge_chunks', chunkId), chunkRec).catch((e) =>
          handleFirestoreError(e, OperationType.CREATE, `knowledge_chunks/${chunkId}`)
        );
        newChunks.push(chunkRec);
      }

      setDocuments((prev) => [docRecord, ...prev]);
      setKnowledgeChunks((prev) => [...prev, ...newChunks]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to index uploaded file');
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleDeleteDocument = async (documentId: string) => {
    if (!uid) return;
    await deleteDoc(doc(db, 'documents', documentId)).catch((e) =>
      handleFirestoreError(e, OperationType.DELETE, `documents/${documentId}`)
    );
    const matchingChunks = knowledgeChunks.filter((c) => c.documentId === documentId);
    for (const c of matchingChunks) {
      await deleteDoc(doc(db, 'knowledge_chunks', c.chunkId)).catch((e) =>
        handleFirestoreError(e, OperationType.DELETE, `knowledge_chunks/${c.chunkId}`)
      );
    }
    setDocuments((prev) => prev.filter((d) => d.documentId !== documentId));
    setKnowledgeChunks((prev) => prev.filter((c) => c.documentId !== documentId));
  };

  const handleSemanticSearch = async (searchQuery: string) => {
    const token = await getIdToken();
    const res = await fetch(apiUrl('/api/rag/search'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: searchQuery,
        chunks: knowledgeChunks.map((c) => ({
          chunkId: c.chunkId,
          documentId: c.documentId,
          fileName: c.fileName,
          chunkIndex: c.chunkIndex,
          content: c.content,
          embedding: c.embedding,
        })),
        topK: 5,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Search failed');
    return data.results || [];
  };

  const handleAnalyzeFile = async (
    file: File,
    focusPrompt?: string
  ): Promise<FileAnalysisResult> => {
    const token = await getIdToken();
    const formData = new FormData();
    formData.append('file', file);
    if (focusPrompt?.trim()) {
      formData.append('focusPrompt', focusPrompt.trim());
    }
    const res = await fetch(apiUrl('/api/files/analyze'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Document analysis failed');
    return data as FileAnalysisResult;
  };

  const handleAskFileQuestion = async (
    analysisId: string,
    question: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>
  ) => {
    const token = await getIdToken();
    const res = await fetch(apiUrl('/api/files/ask'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ analysisId, question, history }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to answer question from file');
    return data as { answer: string; fileName: string; mimeType: string };
  };

  const handleSpeakMessage = async (text: string) => {
    try {
      const token = await getIdToken();
      const res = await fetch(apiUrl('/api/voice/tts'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text,
          voiceName: profile?.preferences?.voiceName || 'Zephyr',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'TTS failed');
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      await audio.play();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to play voice audio');
    }
  };

  const handleApproveTask = async (task: AgentTask) => {
    if (!uid) return;
    try {
      const token = await getIdToken();
      const res = await fetch(apiUrl('/api/tasks/execute'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          taskDescription: task.taskDescription,
          actionType: task.actionType,
          draftPreview: task.result,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Task execution failed');
      const resultText = String(data.result || 'Executed');
      await updateDoc(doc(db, 'tasks', task.taskId), {
        approved: true,
        status: 'completed',
        result: resultText.slice(0, 48000),
        completedAt: serverTimestamp(),
      }).catch((e) => handleFirestoreError(e, OperationType.UPDATE, `tasks/${task.taskId}`));
      setTasks((prev) =>
        prev.map((t) =>
          t.taskId === task.taskId
            ? { ...t, approved: true, status: 'completed', result: resultText }
            : t
        )
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Approval execution failed');
    }
  };

  const handleDeclineTask = async (task: AgentTask) => {
    if (!uid) return;
    await updateDoc(doc(db, 'tasks', task.taskId), {
      approved: false,
      status: 'cancelled',
      completedAt: serverTimestamp(),
    }).catch((e) => handleFirestoreError(e, OperationType.UPDATE, `tasks/${task.taskId}`));
    setTasks((prev) =>
      prev.map((t) => (t.taskId === task.taskId ? { ...t, status: 'cancelled' } : t))
    );
  };

  const handleToggleIntegration = async (provider: string) => {
    if (!uid) return;
    const existing = integrations.find((i) => i.provider === provider);
    if (existing) {
      const nextStatus = existing.connectionStatus === 'connected' ? 'disconnected' : 'connected';
      await updateDoc(doc(db, 'integrations', existing.integrationId), {
        connectionStatus: nextStatus,
        updatedAt: serverTimestamp(),
      }).catch((e) =>
        handleFirestoreError(e, OperationType.UPDATE, `integrations/${existing.integrationId}`)
      );
      setIntegrations((prev) =>
        prev.map((i) =>
          i.integrationId === existing.integrationId ? { ...i, connectionStatus: nextStatus } : i
        )
      );
    } else {
      const integrationId = makeSafeId('int');
      const rec: IntegrationRecord = {
        integrationId,
        userId: uid,
        provider,
        permissions: ['read', 'execute'],
        connectionStatus: 'disconnected',
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'integrations', integrationId), rec).catch((e) =>
        handleFirestoreError(e, OperationType.CREATE, `integrations/${integrationId}`)
      );
      setIntegrations((prev) => [...prev, rec]);
    }
  };

  const handleCreateEmbedConfig = async (payload: {
    name: string;
    systemPrompt: string;
    accentColor: string;
    orbStyle: 'neural' | 'minimal' | 'waveform';
    permittedTools: string[];
    knowledgeDocumentIds: string[];
    allowedOrigins: string[];
  }) => {
    if (!uid) throw new Error('Not signed in');
    const token = await getIdToken();
    const keyRes = await fetch(apiUrl('/api/embed/keys'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const keyData = await keyRes.json();
    if (!keyRes.ok) throw new Error(keyData.error || 'Key generation failed');

    const configId = makeSafeId('emb');
    const cfg: EmbedConfig = {
      configId,
      userId: uid,
      name: payload.name,
      apiKeyPrefix: keyData.apiKeyPrefix,
      apiKeyHash: keyData.apiKeyHash,
      allowedOrigins: payload.allowedOrigins,
      systemPrompt: payload.systemPrompt,
      accentColor: payload.accentColor,
      orbStyle: payload.orbStyle,
      permittedTools: payload.permittedTools,
      knowledgeDocumentIds: payload.knowledgeDocumentIds,
      enabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'embed_configs', configId), cfg).catch((e) =>
      handleFirestoreError(e, OperationType.CREATE, `embed_configs/${configId}`)
    );

    const updated = [cfg, ...embedConfigs];
    setEmbedConfigs(updated);

    await fetch(apiUrl('/api/embed/sync'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        configs: updated,
        chunks: knowledgeChunks,
      }),
    });

    return { rawKey: String(keyData.rawKey), config: cfg };
  };

  const handleToggleEmbedConfig = async (cfg: EmbedConfig) => {
    if (!uid) return;
    const nextEnabled = !cfg.enabled;
    await updateDoc(doc(db, 'embed_configs', cfg.configId), {
      enabled: nextEnabled,
      updatedAt: serverTimestamp(),
    }).catch((e) => handleFirestoreError(e, OperationType.UPDATE, `embed_configs/${cfg.configId}`));

    const updated = embedConfigs.map((c) =>
      c.configId === cfg.configId ? { ...c, enabled: nextEnabled } : c
    );
    setEmbedConfigs(updated);
    const token = await getIdToken();
    await fetch(apiUrl('/api/embed/sync'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ configs: updated, chunks: knowledgeChunks }),
    });
  };

  const handleDeleteEmbedConfig = async (configId: string) => {
    if (!uid) return;
    await deleteDoc(doc(db, 'embed_configs', configId)).catch((e) =>
      handleFirestoreError(e, OperationType.DELETE, `embed_configs/${configId}`)
    );
    const updated = embedConfigs.filter((c) => c.configId !== configId);
    setEmbedConfigs(updated);
    const token = await getIdToken();
    await fetch(apiUrl('/api/embed/sync'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ configs: updated, chunks: knowledgeChunks }),
    });
  };

  const handleDeleteConversation = async (convId: string) => {
    await deleteDoc(doc(db, 'conversations', convId)).catch((e) =>
      handleFirestoreError(e, OperationType.DELETE, `conversations/${convId}`)
    );
    setConversations((prev) => prev.filter((c) => c.conversationId !== convId));
    if (activeConversationId === convId) {
      setActiveConversationId(null);
      setMessages([]);
    }
  };

  // Aggregate workspace artifacts, citations, and tasks for active conversation
  const activeArtifacts = useMemo(() => {
    const list: Artifact[] = [];
    for (const m of messages) {
      if (m.artifacts) list.push(...m.artifacts);
    }
    return list;
  }, [messages]);

  const activeCitations = useMemo(() => {
    const list: Citation[] = [];
    for (const m of messages) {
      if (m.citations) list.push(...m.citations);
    }
    return list;
  }, [messages]);

  const activeActivities = useMemo(() => {
    if (!activeConversationId) return activities.slice(0, 25);
    return activities.filter((a) => a.conversationId === activeConversationId);
  }, [activities, activeConversationId]);

  const activeTasks = useMemo(() => {
    if (!activeConversationId) return tasks.slice(0, 25);
    return tasks.filter((t) => t.conversationId === activeConversationId);
  }, [tasks, activeConversationId]);

  const pendingApprovals = useMemo(
    () => activeTasks.filter((t) => t.status === 'awaiting_approval'),
    [activeTasks]
  );

  const triggerGuestSignIn = (intent?: {
    prompt?: string;
    voice?: boolean;
    section?: NavSection;
    lang?: SupportedLanguage;
  }) => {
    try {
      if (intent?.prompt?.trim()) {
        sessionStorage.setItem('bouni_pending_prompt', intent.prompt.trim());
      }
      if (intent?.voice) {
        sessionStorage.setItem('bouni_pending_voice', '1');
      }
      if (intent?.section) {
        sessionStorage.setItem('bouni_pending_section', intent.section);
      }
      if (intent?.lang) {
        sessionStorage.setItem('bouni_pending_lang', intent.lang);
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
    void signInWithGoogle();
  };

  // Auth Loading Gate
  if (!authReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-white dark:bg-[#202124] text-[#202124] dark:text-[#e8eaed]">
        <div className="flex flex-col items-center gap-4">
          <BouniWordmark compact />
        </div>
      </div>
    );
  }

  // Unauthenticated Welcome Gate — Google Search Homepage Layout
  if (!user) {
    const guestLangs: Array<{ code: SupportedLanguage; label: string }> = [
      { code: 'en', label: 'English' },
      { code: 'ur', label: 'اردو' },
      { code: 'ps', label: 'پښتو' },
      { code: 'hno', label: 'ہندکو' },
    ];

    return (
      <div className="min-h-screen flex flex-col bg-white dark:bg-[#202124] text-[#202124] dark:text-[#e8eaed]">
        {/* Quiet Google-style Top Bar */}
        <header className="px-5 py-3 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-5 text-[14px] text-[#202124] dark:text-[#e8eaed]">
            <button
              type="button"
              onClick={() => triggerGuestSignIn({ voice: true })}
              className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Voice
            </button>
            <button
              type="button"
              onClick={() => triggerGuestSignIn({ section: 'analyze' })}
              className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Files
            </button>
            <button
              type="button"
              onClick={() => triggerGuestSignIn({ section: 'embed' })}
              className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Embed
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <BouniAppLauncher
              onSelectSection={(sec) => triggerGuestSignIn({ section: sec })}
            />

            <button
              type="button"
              onClick={() => triggerGuestSignIn()}
              className="h-[38px] px-5 rounded-full bg-[#1a73e8] hover:bg-[#1765cc] text-white text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in
            </button>
          </div>
        </header>

        {/* Centered Iconic Search Hero */}
        <main className="flex-1 flex flex-col items-center justify-center px-5 pb-16 sm:pb-24">
          <div className="w-full max-w-[584px] flex flex-col items-center">
            <div className="mb-7">
              <BouniWordmark />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerGuestSignIn({ prompt: guestPrompt });
              }}
              className="w-full"
            >
              <div className="flex items-center gap-2 h-[48px] px-4 rounded-full bg-white dark:bg-[#303134] border border-[#dfe1e5] dark:border-[#5f6368] hover:shadow-[0_1px_6px_rgba(32,33,36,0.22)] focus-within:shadow-[0_1px_6px_rgba(32,33,36,0.24)] focus-within:border-transparent transition-shadow duration-150">
                <Search className="w-[18px] h-[18px] text-[#9aa0a6] shrink-0" />
                <input
                  type="text"
                  value={guestPrompt}
                  onChange={(e) => setGuestPrompt(e.target.value)}
                  placeholder="Ask Bouni anything, speak, or paste a task..."
                  aria-label="Ask Bouni"
                  className="flex-1 min-w-0 bg-transparent text-[15px] text-[#202124] dark:text-[#e8eaed] placeholder:text-[#70757a] dark:placeholder:text-[#9aa0a6] focus:outline-none"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => triggerGuestSignIn({ section: 'analyze' })}
                    title="Upload or analyze files"
                    aria-label="Upload or analyze files"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
                  >
                    <FileUp className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerGuestSignIn({ voice: true })}
                    title="Talk to Bouni live"
                    aria-label="Start live voice conversation"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#4285f4] dark:text-[#8ab4f8] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
                  >
                    <Mic className="w-[19px] h-[19px]" />
                  </button>
                </div>
              </div>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="submit"
                  className="h-[36px] px-4 rounded-[4px] bg-[#f8f9fa] dark:bg-[#303134] border border-[#f8f9fa] dark:border-[#303134] hover:border-[#dadce0] dark:hover:border-[#5f6368] hover:shadow-[0_1px_1px_rgba(0,0,0,0.08)] text-[14px] text-[#3c4043] dark:text-[#e8eaed] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ask Bouni
                </button>
                <button
                  type="button"
                  onClick={() => triggerGuestSignIn({ voice: true })}
                  className="h-[36px] px-4 rounded-[4px] bg-[#f8f9fa] dark:bg-[#303134] border border-[#f8f9fa] dark:border-[#303134] hover:border-[#dadce0] dark:hover:border-[#5f6368] hover:shadow-[0_1px_1px_rgba(0,0,0,0.08)] text-[14px] text-[#3c4043] dark:text-[#e8eaed] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Start Voice Call
                </button>
              </div>
            </form>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[13px] text-[#4d5156] dark:text-[#bdc1c6]">
              <span>Bouni offered in:</span>
              {guestLangs.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    setLanguage(opt.code);
                    triggerGuestSignIn({ lang: opt.code });
                  }}
                  className={`hover:underline cursor-pointer ${
                    language === opt.code
                      ? 'text-[#1a0dab] dark:text-[#8ab4f8] font-medium'
                      : 'text-[#1a0dab] dark:text-[#8ab4f8]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {authError && (
              <p className="mt-6 w-full text-center text-xs text-[#c5221f] dark:text-[#f28b82] bg-[#fce8e6] dark:bg-[#ea4335]/15 border border-[#ea4335]/30 rounded-lg px-4 py-2.5">
                {authError}
              </p>
            )}
          </div>
        </main>

        {/* Quiet Google-style Footer */}
        <footer className="bg-[#f2f2f2] dark:bg-[#171717] text-[13px] text-[#70757a] dark:text-[#9aa0a6] shrink-0">
          <div className="px-6 py-3 border-b border-[#dadce0] dark:border-[#3c4043]">
            <span>Bouni Call</span>
          </div>
          <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <button
                type="button"
                onClick={() => triggerGuestSignIn({ voice: true })}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                Live Voice
              </button>
              <button
                type="button"
                onClick={() => triggerGuestSignIn({ section: 'analyze' })}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                Analyze Files
              </button>
              <button
                type="button"
                onClick={() => triggerGuestSignIn({ section: 'knowledge' })}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                Knowledge Base
              </button>
              <button
                type="button"
                onClick={() => triggerGuestSignIn({ section: 'embed' })}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                Embed SDK
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <PWAInstallButton variant="link" />
              <button
                type="button"
                onClick={toggleTheme}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                {theme === 'dark' ? 'Light mode' : 'Dark mode'}
              </button>
              <button
                type="button"
                onClick={() => triggerGuestSignIn()}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                Sign in
              </button>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  const isWorkspaceEmptyHome =
    activeSection === 'workspace' &&
    messages.length === 0 &&
    !liveVoice.isConnected &&
    !liveVoice.isConnecting;

  return (
    <div className="h-screen flex overflow-hidden bg-white dark:bg-[#202124] text-[#202124] dark:text-[#e8eaed]">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          if (liveVoice.isConnected) liveVoice.endCall();
          setActiveConversationId(id);
        }}
        onNewConversation={() => {
          if (liveVoice.isConnected) liveVoice.endCall();
          setActiveConversationId(null);
          setMessages([]);
        }}
        onDeleteConversation={(id) => void handleDeleteConversation(id)}
        profile={profile}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={() => void logout()}
        mobileOpen={sidebarMobileOpen}
        onCloseMobile={() => setSidebarMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top Bar — whisper-quiet on empty home like Google Search */}
        <header
          className={`h-14 px-4 sm:px-5 flex items-center justify-between gap-4 shrink-0 bg-white dark:bg-[#202124] ${
            isWorkspaceEmptyHome ? '' : 'border-b border-[#dadce0] dark:border-[#3c4043]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarMobileOpen(true)}
              aria-label="Open menu"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isWorkspaceEmptyHome ? (
              <div className="hidden sm:flex items-center gap-5 text-[14px] text-[#202124] dark:text-[#e8eaed]">
                <button
                  type="button"
                  onClick={() => setActiveSection('analyze')}
                  className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Files
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('embed')}
                  className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Embed
                </button>
              </div>
            ) : (
              <span className="text-sm font-medium text-[#202124] dark:text-[#e8eaed] truncate">
                {activeSection === 'workspace'
                  ? conversations.find((c) => c.conversationId === activeConversationId)?.title ||
                    'New Conversation'
                  : activeSection === 'analyze'
                  ? 'Analyze Docs & Files'
                  : activeSection === 'knowledge'
                  ? 'Knowledge Base'
                  : activeSection === 'memory'
                  ? 'Personal AI Brain'
                  : activeSection === 'agents'
                  ? 'Agents & Tasks'
                  : activeSection === 'embed'
                  ? 'Embed Studio'
                  : 'Settings'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {activeSection === 'workspace' && !isWorkspaceEmptyHome && (
              <button
                type="button"
                onClick={() => setWorkspaceOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#dadce0] dark:border-[#5f6368] text-xs font-medium text-[#3c4043] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PanelRight className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {workspaceOpen ? 'Hide Workspace' : 'Workspace'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setFloatingOpen((v) => !v)}
              title={floatingOpen ? 'Close floating window' : 'Open floating window'}
              aria-label={floatingOpen ? 'Close floating window' : 'Open floating window'}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                floatingOpen
                  ? 'bg-[#e8f0fe] text-[#1a73e8] dark:bg-[#1a73e8]/20 dark:text-[#8ab4f8]'
                  : 'text-[#5f6368] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134]'
              }`}
            >
              <PictureInPicture2 className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <BouniAppLauncher
              activeSection={activeSection}
              onSelectSection={setActiveSection}
            />

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-label="Account menu"
                aria-expanded={profileMenuOpen}
                className="w-9 h-9 rounded-full overflow-hidden border border-[#dadce0] dark:border-[#5f6368] flex items-center justify-center bg-[#e8f0fe] text-[#1a73e8] dark:bg-[#1a73e8]/25 dark:text-[#8ab4f8] text-sm font-semibold cursor-pointer"
              >
                {profile?.profileImage ? (
                  <img
                    src={profile.profileImage}
                    alt={profile.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (profile?.name || 'B').charAt(0).toUpperCase()
                )}
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-[#e9eef6] dark:bg-[#28292c] p-3 shadow-[0_8px_28px_rgba(32,33,36,0.18)] border border-[#dadce0]/70 dark:border-[#3c4043] z-50 space-y-2.5">
                    <div className="rounded-xl bg-white dark:bg-[#202124] px-3.5 py-3 text-center">
                      <div className="text-sm font-medium text-[#202124] dark:text-[#e8eaed] truncate">
                        {profile?.name || 'Bouni User'}
                      </div>
                      <div className="text-xs text-[#70757a] dark:text-[#9aa0a6] truncate">
                        {profile?.email || ''}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setActiveSection('settings');
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-[#3c4043] dark:text-[#e8eaed] hover:bg-white dark:hover:bg-[#303134] cursor-pointer"
                      >
                        Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void logout();
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-[#c5221f] dark:text-[#f28b82] hover:bg-white dark:hover:bg-[#303134] cursor-pointer"
                      >
                        Sign out
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {bannerError && (
          <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-center justify-between gap-4">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Section Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {activeSection === 'workspace' && (
            <>
              <ConversationStage
                messages={messages}
                recentConversations={conversations}
                isSendingText={isSendingText}
                isUploadingFile={isUploadingFile}
                language={language}
                thinkingLevel={thinkingLevel}
                onChangeLanguage={(lang) => {
                  setLanguage(lang);
                  void updatePreferences({ language: lang });
                }}
                onChangeThinkingLevel={(lvl) => {
                  setThinkingLevel(lvl);
                  void updatePreferences({ thinkingLevel: lvl });
                }}
                onSendMessage={(txt, screen) => void handleSendText(txt, screen)}
                onUploadFile={(file) => void handleUploadDocument(file)}
                onOpenAnalyzeFiles={() => setActiveSection('analyze')}
                onSelectConversation={(id) => setActiveConversationId(id)}
                onSpeakMessage={(txt) => void handleSpeakMessage(txt)}
                isVoiceConnected={liveVoice.isConnected}
                isVoiceConnecting={liveVoice.isConnecting}
                isMuted={liveVoice.isMuted}
                isPaused={liveVoice.isPaused}
                isScreenSharing={liveVoice.isScreenSharing}
                orbState={liveVoice.orbState}
                inputLevel={liveVoice.inputLevel}
                outputLevel={liveVoice.outputLevel}
                liveUserCaption={liveVoice.liveUserCaption}
                liveAssistantCaption={liveVoice.liveAssistantCaption}
                onStartVoice={() => void handleStartVoice()}
                onEndVoice={liveVoice.endCall}
                onToggleMute={liveVoice.toggleMute}
                onTogglePause={liveVoice.togglePause}
                onInterruptVoice={liveVoice.interruptAssistant}
                onToggleScreenShare={() => void liveVoice.toggleScreenShare()}
                pendingApprovalTasks={pendingApprovals}
                onApproveTask={(t) => void handleApproveTask(t)}
                onDeclineTask={(t) => void handleDeclineTask(t)}
              />

              {workspaceOpen && (
                <>
                  <div className="hidden xl:block h-full">
                    <WorkspacePanel
                      activities={activeActivities}
                      artifacts={activeArtifacts}
                      citations={activeCitations}
                      tasks={activeTasks}
                      onApproveTask={(t) => void handleApproveTask(t)}
                      onDeclineTask={(t) => void handleDeclineTask(t)}
                    />
                  </div>
                  <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
                    <div
                      className="fixed inset-0 bg-black/55"
                      onClick={() => setWorkspaceOpen(false)}
                    />
                    <div className="relative z-10 w-full max-w-sm h-full">
                      <WorkspacePanel
                        activities={activeActivities}
                        artifacts={activeArtifacts}
                        citations={activeCitations}
                        tasks={activeTasks}
                        onApproveTask={(t) => void handleApproveTask(t)}
                        onDeclineTask={(t) => void handleDeclineTask(t)}
                      />
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {activeSection === 'analyze' && (
            <AnalyzeFilesView
              onAnalyzeFile={handleAnalyzeFile}
              onAskFileQuestion={handleAskFileQuestion}
              onSaveToKnowledgeBase={handleUploadDocument}
            />
          )}

          {activeSection === 'knowledge' && (
            <KnowledgeBaseView
              documents={documents}
              chunks={knowledgeChunks}
              isUploading={isUploadingFile}
              onUploadFile={handleUploadDocument}
              onDeleteDocument={handleDeleteDocument}
              onSemanticSearch={handleSemanticSearch}
              getIdToken={getIdToken}
              onAskBouni={(prompt) => {
                setActiveSection('workspace');
                void handleSendText(prompt);
              }}
            />
          )}

          {activeSection === 'memory' && (
            <MemoryManagerView
              memories={memories}
              onAddMemory={async (type, content, imp) => persistMemory(type, content, imp)}
              onDeleteMemory={async (memoryId) => {
                await deleteDoc(doc(db, 'memories', memoryId)).catch((e) =>
                  handleFirestoreError(e, OperationType.DELETE, `memories/${memoryId}`)
                );
                setMemories((prev) => prev.filter((m) => m.memoryId !== memoryId));
              }}
            />
          )}

          {activeSection === 'agents' && (
            <AgentsTasksView
              tasks={tasks}
              integrations={integrations}
              onApproveTask={handleApproveTask}
              onDeclineTask={handleDeclineTask}
              onToggleIntegration={handleToggleIntegration}
            />
          )}

          {activeSection === 'embed' && (
            <EmbedStudioView
              configs={embedConfigs}
              documents={documents}
              onCreateEmbedConfig={handleCreateEmbedConfig}
              onToggleEmbedConfig={handleToggleEmbedConfig}
              onDeleteEmbedConfig={handleDeleteEmbedConfig}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              profile={profile}
              theme={theme}
              onToggleTheme={toggleTheme}
              onUpdatePreferences={updatePreferences}
            />
          )}
        </div>
      </div>

      <FloatingBouniWindow
        open={floatingOpen}
        onClose={() => setFloatingOpen(false)}
        messages={messages}
        isSendingText={isSendingText}
        isVoiceConnected={liveVoice.isConnected}
        isVoiceConnecting={liveVoice.isConnecting}
        isMuted={liveVoice.isMuted}
        isScreenSharing={liveVoice.isScreenSharing}
        orbState={liveVoice.orbState}
        inputLevel={liveVoice.inputLevel}
        outputLevel={liveVoice.outputLevel}
        liveUserCaption={liveVoice.liveUserCaption}
        liveAssistantCaption={liveVoice.liveAssistantCaption}
        theme={theme}
        onSendMessage={(txt) => void handleSendText(txt)}
        onStartVoice={() => void handleStartVoice()}
        onEndVoice={liveVoice.endCall}
        onToggleMute={liveVoice.toggleMute}
        onToggleScreenShare={() => void liveVoice.toggleScreenShare()}
        onOpenFullChat={() => {
          setActiveSection('workspace');
          setFloatingOpen(false);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BouniShell />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
