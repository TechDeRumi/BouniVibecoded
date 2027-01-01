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
import { Menu, PanelRight, Sun, Moon } from 'lucide-react';
import { AgentsTasksView } from './components/AgentsTasksView';
import { AnalyzeFilesView } from './components/AnalyzeFilesView';
import { ConversationStage } from './components/ConversationStage';
import { EmbedStudioView } from './components/EmbedStudioView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { MemoryManagerView } from './components/MemoryManagerView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SettingsView } from './components/SettingsView';
import { NavSection, Sidebar } from './components/Sidebar';
import { VoiceOrb } from './components/VoiceOrb';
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
  const [workspaceOpen, setWorkspaceOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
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

        if (loadedConvs.length > 0 && !activeConversationId) {
          setActiveConversationId(loadedConvs[0].conversationId);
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

  // Auth Loading Gate
  if (!authReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-white dark:bg-[#090A0F] text-slate-900 dark:text-slate-100">
        <div className="flex flex-col items-center gap-4">
          <img
            src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
            alt="Bouni Call"
            referrerPolicy="no-referrer"
            className="h-16 w-auto object-contain rounded-xl bg-white p-1"
          />
          <p className="text-sm text-slate-500 dark:text-slate-400">Initializing Bouni Call...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated Welcome Gate
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-white dark:bg-[#090A0F] text-slate-900 dark:text-slate-100">
        <header className="px-6 py-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#090A0F]">
          <div className="flex items-center gap-2">
            <img
              src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
              alt="Bouni Call"
              referrerPolicy="no-referrer"
              className="h-10 w-auto object-contain rounded-lg bg-white px-1 py-0.5"
            />
            <span className="font-display font-medium text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              Call
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6 bg-white dark:bg-[#090A0F]">
          <div className="max-w-xl w-full text-center space-y-8">
            <div className="flex items-center justify-center gap-6">
              <img
                src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
                alt="Bouni Call Mascot and Logo"
                referrerPolicy="no-referrer"
                className="h-28 w-auto object-contain rounded-2xl bg-white p-2 border border-slate-200/80"
              />
              <VoiceOrb state="idle" onClick={signInWithGoogle} />
            </div>
            <div className="space-y-3">
              <h1 className="text-3xl sm:text-4xl font-semibold font-display tracking-tight text-balance">
                Talk to AI. Let AI think, understand, and get things done.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                Real-time duplex voice intelligence, private RAG knowledge base, specialized multi-agent execution, and embeddable assistant SDK.
              </p>
            </div>

            {authError && (
              <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                {authError}
              </p>
            )}

            <div>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                Continue with Google
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="h-screen flex overflow-hidden bg-white dark:bg-[#090A0F] text-slate-900 dark:text-slate-100">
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
        {/* Top Mobile/Workspace Bar */}
        <header className="h-13 px-4 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4 shrink-0 bg-white dark:bg-[#090A0F]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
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
          </div>

          {activeSection === 'workspace' && (
            <button
              type="button"
              onClick={() => setWorkspaceOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span>{workspaceOpen ? 'Hide Workspace' : 'Show Workspace'}</span>
            </button>
          )}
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
