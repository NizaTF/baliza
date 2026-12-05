import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  Timestamp,
  addDoc,
  collection,
  doc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { PlayerRole } from '../types/game';
import { safeSessionGet, safeSessionSet } from './safeStorage';
import { isForceLocalSandboxEnabled } from './soloSandbox';
import { isSupabaseConfigured, supabase } from './supabaseClient';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (
    typeof window === 'undefined' ||
    isForceLocalSandboxEnabled() ||
    !auth.currentUser
  ) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const VALID_ROOM_CODE_REGEX = /^[A-Z0-9]+$/;
export const CHAT_TEXT_MAX_LENGTH = 180;
const SANDBOX_CHAT_EVENT = 'baliza:sandbox-chat-updated';

export type ChatChannel = 'all' | 'team' | 'spectators';

export interface RoomChatMessage {
  id: string;
  roomId: string;
  roomCode: string;
  authUid: string;
  senderPlayerId: string;
  senderName: string;
  senderEmoji: string;
  senderRole: PlayerRole;
  channel: ChatChannel;
  text: string;
  createdAtMs: number;
}

function sanitizeIdForBlueprint(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return VALID_ID_REGEX.test(cleaned) && cleaned.length > 0
    ? cleaned
    : `${fallbackPrefix}_${Date.now()}`;
}

function sanitizeRoomCodeForBlueprint(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  if (cleaned.length >= 2 && VALID_ROOM_CODE_REGEX.test(cleaned)) {
    return cleaned;
  }
  return 'SALA';
}

function readStoredChat(roomId: string): RoomChatMessage[] {
  try {
    const raw = safeSessionGet(`baliza_sandbox_chat_${roomId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RoomChatMessage[]) : [];
  } catch {
    return [];
  }
}

function mergeChatMessages(
  existing: RoomChatMessage[],
  incoming: RoomChatMessage[]
): RoomChatMessage[] {
  const map = new Map<string, RoomChatMessage>();
  for (const m of existing) {
    if (m && typeof m.id === 'string') map.set(m.id, m);
  }
  for (const m of incoming) {
    if (m && typeof m.id === 'string') map.set(m.id, m);
  }
  return Array.from(map.values())
    .sort((a, b) => a.createdAtMs - b.createdAtMs)
    .slice(-80);
}

const chatListeners = new Set<(roomId: string) => void>();

function writeStoredChat(roomId: string, messages: RoomChatMessage[]): void {
  const merged = mergeChatMessages([], messages);
  safeSessionSet(`baliza_sandbox_chat_${roomId}`, JSON.stringify(merged));
  chatListeners.forEach((fn) => fn(roomId));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SANDBOX_CHAT_EVENT, { detail: { roomId } })
    );
  }
}

function normalizeIncomingMessage(
  raw: unknown,
  fallbackRoomId: string
): RoomChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const id = typeof d.id === 'string' && d.id ? d.id : null;
  const text = typeof d.text === 'string' ? d.text.trim() : '';
  if (!id || !text) return null;
  const channel: ChatChannel =
    d.channel === 'spectators'
      ? 'spectators'
      : d.channel === 'team'
      ? 'team'
      : 'all';
  return {
    id,
    roomId: typeof d.roomId === 'string' ? d.roomId : fallbackRoomId,
    roomCode: typeof d.roomCode === 'string' ? d.roomCode : 'SALA',
    authUid: typeof d.authUid === 'string' ? d.authUid : 'guest',
    senderPlayerId:
      typeof d.senderPlayerId === 'string' ? d.senderPlayerId : '',
    senderName: typeof d.senderName === 'string' ? d.senderName : 'Jugador',
    senderEmoji: typeof d.senderEmoji === 'string' ? d.senderEmoji : '💬',
    senderRole: d.senderRole === 'seeker' ? 'seeker' : 'hider',
    channel,
    text: text.slice(0, CHAT_TEXT_MAX_LENGTH),
    createdAtMs:
      typeof d.createdAtMs === 'number' && Number.isFinite(d.createdAtMs)
        ? d.createdAtMs
        : Date.now(),
  };
}

interface ActiveRemoteChatHandle {
  isSubscribed: () => boolean;
  sendMessage: (msg: RoomChatMessage) => void;
}

const activeRemoteChats = new Map<string, ActiveRemoteChatHandle>();

export function subscribeChatAuth(
  callback: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogleForChat(): Promise<User | null> {
  const res = await signInWithPopup(auth, googleProvider);
  return res.user;
}

export async function signOutChat(): Promise<void> {
  await signOut(auth);
}

export function subscribeRoomChatMessages(
  roomId: string,
  onMessages: (messages: RoomChatMessage[]) => void,
  _onError?: (err: Error) => void,
  options?: { forceLocal?: boolean }
): () => void {
  const safeRoomId = sanitizeIdForBlueprint(roomId, 'room');
  const useRemote =
    !options?.forceLocal &&
    !isForceLocalSandboxEnabled() &&
    isSupabaseConfigured &&
    Boolean(supabase);

  onMessages(readStoredChat(safeRoomId));

  const localListener = (updatedRoomId: string) => {
    if (updatedRoomId === safeRoomId) {
      onMessages(readStoredChat(safeRoomId));
    }
  };
  chatListeners.add(localListener);

  let localBroadcast: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    localBroadcast = new BroadcastChannel(`baliza-chat-${safeRoomId}`);
    localBroadcast.onmessage = (
      event: MessageEvent<{ kind?: string; message?: RoomChatMessage }>
    ) => {
      const normalized = normalizeIncomingMessage(
        event.data?.message,
        safeRoomId
      );
      if (normalized) {
        const merged = mergeChatMessages(readStoredChat(safeRoomId), [
          normalized,
        ]);
        writeStoredChat(safeRoomId, merged);
      }
    };
  }

  const handleWindowEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<{ roomId?: string }>).detail;
    if (!detail?.roomId || detail.roomId === safeRoomId) {
      onMessages(readStoredChat(safeRoomId));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(SANDBOX_CHAT_EVENT, handleWindowEvent);
  }

  let remoteCleanup: (() => void) | null = null;
  if (useRemote && supabase) {
    const client = supabase;
    let isSubscribed = false;
    const pendingSendQueue: RoomChatMessage[] = [];
    const channel = client.channel(`room-chat-${safeRoomId}`, {
      config: { broadcast: { self: false } },
    });

    const sendChatPayload = (msg: RoomChatMessage) => {
      if (!isSubscribed) {
        pendingSendQueue.push(msg);
        return;
      }
      void channel.send({
        type: 'broadcast',
        event: 'chat_message',
        payload: msg,
      });
    };

    activeRemoteChats.set(safeRoomId, {
      isSubscribed: () => isSubscribed,
      sendMessage: sendChatPayload,
    });

    channel
      .on('broadcast', { event: 'chat_message' }, (msg) => {
        const normalized = normalizeIncomingMessage(msg.payload, safeRoomId);
        if (!normalized) return;
        const merged = mergeChatMessages(readStoredChat(safeRoomId), [
          normalized,
        ]);
        writeStoredChat(safeRoomId, merged);
      })
      .on('broadcast', { event: 'chat_history_req' }, () => {
        const existing = readStoredChat(safeRoomId);
        if (existing.length > 0 && isSubscribed) {
          void channel.send({
            type: 'broadcast',
            event: 'chat_history_res',
            payload: { messages: existing.slice(-50) },
          });
        }
      })
      .on('broadcast', { event: 'chat_history_res' }, (msg) => {
        const rawList = (msg.payload as { messages?: unknown[] } | undefined)
          ?.messages;
        if (!Array.isArray(rawList) || rawList.length === 0) return;
        const valid = rawList
          .map((item) => normalizeIncomingMessage(item, safeRoomId))
          .filter((item): item is RoomChatMessage => item !== null);
        if (valid.length > 0) {
          const merged = mergeChatMessages(readStoredChat(safeRoomId), valid);
          writeStoredChat(safeRoomId, merged);
        }
      })
      .subscribe((status) => {
        isSubscribed = status === 'SUBSCRIBED';
        if (isSubscribed) {
          while (pendingSendQueue.length > 0) {
            const queued = pendingSendQueue.shift();
            if (queued) {
              void channel.send({
                type: 'broadcast',
                event: 'chat_message',
                payload: queued,
              });
            }
          }
          void channel.send({
            type: 'broadcast',
            event: 'chat_history_req',
            payload: { at: Date.now() },
          });
        }
      });

    remoteCleanup = () => {
      activeRemoteChats.delete(safeRoomId);
      void client.removeChannel(channel);
    };
  }

  return () => {
    chatListeners.delete(localListener);
    localBroadcast?.close();
    if (typeof window !== 'undefined') {
      window.removeEventListener(SANDBOX_CHAT_EVENT, handleWindowEvent);
    }
    remoteCleanup?.();
  };
}

export async function sendRoomChatMessage(input: {
  roomId: string;
  roomCode: string;
  senderPlayerId: string;
  senderName: string;
  senderEmoji: string;
  senderRole: PlayerRole;
  channel: ChatChannel;
  text: string;
  forceLocal?: boolean;
}): Promise<void> {
  const cleanText = input.text
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_TEXT_MAX_LENGTH);
  if (!cleanText) return;

  const safeRoomId = sanitizeIdForBlueprint(input.roomId, 'room');
  const safeRoomCode = sanitizeRoomCodeForBlueprint(input.roomCode);
  const safePlayerId = sanitizeIdForBlueprint(input.senderPlayerId, 'player');
  const safeName = (input.senderName.trim() || 'Jugador').slice(0, 24);
  const safeEmoji = (input.senderEmoji.trim() || '🏃').slice(0, 16);

  const msg: RoomChatMessage = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    roomId: safeRoomId,
    roomCode: safeRoomCode,
    authUid: auth.currentUser?.uid || `guest_${safePlayerId}`,
    senderPlayerId: safePlayerId,
    senderName: safeName,
    senderEmoji: safeEmoji,
    senderRole: input.senderRole,
    channel: input.channel,
    text: cleanText,
    createdAtMs: Date.now(),
  };

  // Persistir localmente de inmediato para respuesta instantánea en el remitente
  const merged = mergeChatMessages(readStoredChat(safeRoomId), [msg]);
  writeStoredChat(safeRoomId, merged);

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(`baliza-chat-${safeRoomId}`);
      ch.postMessage({ kind: 'chat_message', message: msg });
      ch.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }

  const useRemote =
    !input.forceLocal &&
    !isForceLocalSandboxEnabled() &&
    isSupabaseConfigured &&
    Boolean(supabase);

  if (!useRemote || !supabase) return;

  const activeHandle = activeRemoteChats.get(safeRoomId);
  if (activeHandle) {
    activeHandle.sendMessage(msg);
    return;
  }

  // Fallback si se llama fuera de un drawer montado: abrir canal breve y emitir
  const tempChannel = supabase.channel(`room-chat-${safeRoomId}`, {
    config: { broadcast: { self: false } },
  });
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      void supabase?.removeChannel(tempChannel);
      resolve();
    }, 2500);
    tempChannel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void tempChannel
          .send({
            type: 'broadcast',
            event: 'chat_message',
            payload: msg,
          })
          .finally(() => {
            clearTimeout(timeout);
            setTimeout(() => {
              void supabase?.removeChannel(tempChannel);
              resolve();
            }, 250);
          });
      }
    });
  });
}
