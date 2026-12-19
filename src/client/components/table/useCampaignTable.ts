import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CampaignAudioState,
  CampaignAudioTrack,
  CampaignTable,
  CharacterRecord,
  ChatMessage,
  InitiativeEntry,
  PointerMarker,
  PresenceUser,
  RollResult,
  Scene,
  Token,
} from "../../../shared/types";
import { api } from "../../api";
import { connectSocket, joinCampaign } from "../../socket";
import { revisionAction } from "../../../shared/revisions";
import {
  applyCharacterCreated,
  applyCharacterUpdated,
  applyChatMessage,
  applyFogUpdated,
  applySceneCreated,
  applySceneDeleted,
  applySceneUpdated,
  applyTokenCreated,
  applyTokenDeleted,
  applyTokenMoved,
  applyTokenUpdated,
  mergeSnapshotMessages,
  toggleTokenSelection,
} from "./tableEvents";

type ToastKind = "info" | "success" | "error";

export interface LiveRollReveal {
  messageId: string;
  result: RollResult;
  roller: string;
  /** Account that made the roll, used for the "only my rolls" tray setting. */
  userId: string | null;
}

export interface UseCampaignTableOptions {
  initial: CampaignTable;
  campaignId: string;
  toast: (message: string, kind?: ToastKind) => void;
  /** Called once per live roll message so the table can queue a shared reveal. */
  onRollRevealed?: (roll: LiveRollReveal) => void;
}

/**
 * Owns the live campaign-table state and the Socket.IO subscription. Keeping
 * this out of VttTable makes the event application testable and prevents the
 * component from growing another state machine.
 */
export function useCampaignTable({
  initial,
  campaignId,
  toast,
  onRollRevealed,
}: UseCampaignTableOptions) {
  const [scenes, setScenes] = useState<Scene[]>(initial.scenes);
  const [tokens, setTokens] = useState<Token[]>(initial.tokens);
  const [characters, setCharacters] = useState<CharacterRecord[]>(initial.characters);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(initial.activeSceneId);
  const [messages, setMessages] = useState<ChatMessage[]>(initial.messages);
  const [initiative, setInitiative] = useState<InitiativeEntry[]>(initial.initiative);
  const [round, setRound] = useState(initial.round);
  const [turnIndex, setTurnIndex] = useState(initial.turnIndex);
  const [canUndoTurn, setCanUndoTurn] = useState(Boolean(initial.canUndoTurn));
  const [undoTurnLabel, setUndoTurnLabel] = useState<string | null>(initial.undoTurnLabel ?? null);
  const [undoTurnKind, setUndoTurnKind] = useState<"turn" | "round" | null>(
    initial.undoTurnKind ?? null
  );
  const [audioTracks, setAudioTracks] = useState<CampaignAudioTrack[]>(initial.audioTracks ?? []);
  const [audioState, setAudioState] = useState<CampaignAudioState>(
    initial.audioState ?? {
      trackId: null,
      playing: false,
      position: 0,
      updatedAt: 0,
      serverTime: 0,
    }
  );
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [selectedTokenId, setSelectedTokenIdState] = useState<string | null>(null);
  const [selectedTokenIds, setSelectedTokenIds] = useState<string[]>([]);
  const [remotePointers, setRemotePointers] = useState<
    Record<string, PointerMarker & { ts: number }>
  >({});
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "online" | "offline">(
    "connecting"
  );

  const revisionRef = useRef(initial.revision);
  /** Latest GM initiative version, echoed back on `initiative:update`. */
  const initiativeVersionRef = useRef<string | undefined>(initial.initiativeVersion);
  const refreshingRef = useRef(false);
  const refreshSeq = useRef(0);
  const onRollRevealedRef = useRef(onRollRevealed);
  onRollRevealedRef.current = onRollRevealed;
  const pointerTimers = useRef<Map<string, number>>(new Map());
  const scenesRef = useRef(scenes);
  const tokensRef = useRef(tokens);
  const activeSceneIdRef = useRef(activeSceneId);
  scenesRef.current = scenes;
  tokensRef.current = tokens;
  activeSceneIdRef.current = activeSceneId;

  const setSelectedTokenId = useCallback((tokenId: string | null) => {
    setSelectedTokenIdState(tokenId);
    setSelectedTokenIds(tokenId ? [tokenId] : []);
  }, []);

  const selectToken = useCallback((tokenId: string | null, additive = false) => {
    if (!tokenId) {
      setSelectedTokenIdState(null);
      setSelectedTokenIds([]);
      return;
    }
    if (!additive) {
      setSelectedTokenIdState(tokenId);
      setSelectedTokenIds([tokenId]);
      return;
    }
    setSelectedTokenIds((current) => {
      const next = toggleTokenSelection(current, tokenId);
      setSelectedTokenIdState(next.includes(tokenId) ? tokenId : (next[0] ?? null));
      return next;
    });
  }, []);

  const selectTokens = useCallback((tokenIds: string[], additive = false) => {
    setSelectedTokenIds((current) => {
      const next = additive ? [...new Set([...current, ...tokenIds])] : tokenIds;
      setSelectedTokenIdState(next[0] ?? null);
      return next;
    });
  }, []);

  const refreshTable = useCallback(async () => {
    const sequence = ++refreshSeq.current;
    try {
      const snapshot = await api<CampaignTable>(`/api/campaigns/${campaignId}/table`);
      // A newer refresh finished first, or a live event advanced the campaign
      // revision while this request was in flight: keep the newer state.
      if (sequence !== refreshSeq.current) return;
      if (snapshot.revision < revisionRef.current) return;
      setScenes(snapshot.scenes);
      setTokens(snapshot.tokens);
      setCharacters(snapshot.characters);
      setActiveSceneId(snapshot.activeSceneId);
      setInitiative(snapshot.initiative);
      setRound(snapshot.round);
      setTurnIndex(snapshot.turnIndex);
      initiativeVersionRef.current = snapshot.initiativeVersion;
      setCanUndoTurn(Boolean(snapshot.canUndoTurn));
      setUndoTurnLabel(snapshot.undoTurnLabel ?? null);
      setUndoTurnKind(snapshot.undoTurnKind ?? null);
      setAudioTracks(snapshot.audioTracks ?? []);
      setAudioState(
        snapshot.audioState ?? {
          trackId: null,
          playing: false,
          position: 0,
          updatedAt: 0,
          serverTime: 0,
        }
      );
      revisionRef.current = snapshot.revision;
      setMessages((current) => mergeSnapshotMessages(current, snapshot.messages));
      setSelectedTokenIds((current) =>
        current.filter((tokenId) => snapshot.tokens.some((token) => token.id === tokenId))
      );
      setSelectedTokenIdState((current) =>
        current && snapshot.tokens.some((token) => token.id === current) ? current : null
      );
    } catch (error) {
      toast(
        `Could not refresh the table: ${error instanceof Error ? error.message : "Unknown error"}`,
        "error"
      );
    }
  }, [campaignId, toast]);

  useEffect(() => {
    const socket = connectSocket();
    setConnectionStatus("connecting");
    const pointerTimersAtMount = pointerTimers.current;
    const leaveCampaignRoom = joinCampaign(campaignId, (ack) => {
      const result = ack as { ok?: boolean; role?: string; presence?: PresenceUser[] } | undefined;
      if (result?.presence) setPresence(result.presence);
      if (!result?.ok) {
        setConnectionStatus("offline");
        toast("Could not join the live table.", "error");
        return;
      }
      setConnectionStatus("online");
      // The initial snapshot may have been loaded before the GM created a
      // scene or moved tokens. Always reconcile once the room is joined.
      void refreshTable();
    });
    const onDisconnect = () => {
      // Never replay table writes made while the socket was down. A reconnect
      // reconciles from the authoritative snapshot instead.
      socket.sendBuffer = [];
      setConnectionStatus("offline");
    };
    const onConnectError = () => {
      socket.sendBuffer = [];
      setConnectionStatus("offline");
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible" && socket.connected) void refreshTable();
    };
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    document.addEventListener("visibilitychange", onVisibility);

    const onPresence = (users: PresenceUser[]) => setPresence(users);
    const onTokenMoved = (payload: { tokenId: string; x: number; y: number }) =>
      setTokens((current) => applyTokenMoved(current, payload));
    const onTokenCreated = (token: Token) => {
      // The creating client selects the token from its emit ack. A broadcast
      // must not steal another player's selection or overwrite a quick-panel
      // draft.
      setTokens((current) => applyTokenCreated(current, token));
    };
    const onTokenUpdated = (token: Token) =>
      setTokens((current) => applyTokenUpdated(current, token));
    const onTokenDeleted = ({ tokenId }: { tokenId: string }) => {
      setTokens((current) => applyTokenDeleted(current, tokenId));
      setSelectedTokenIds((current) => {
        const next = current.filter((id) => id !== tokenId);
        setSelectedTokenIdState((primary) => (primary === tokenId ? (next[0] ?? null) : primary));
        return next;
      });
    };
    const onFogUpdated = (payload: {
      sceneId: string;
      cells: string[];
      mode: "reveal" | "hide" | "replace" | "all";
    }) => setScenes((current) => applyFogUpdated(current, payload));
    const onSceneActivated = ({ sceneId }: { sceneId: string }) => {
      setActiveSceneId(sceneId);
      setSelectedTokenIdState(null);
      setSelectedTokenIds([]);
    };
    const onSceneUpdated = (scene: Scene) =>
      setScenes((current) => applySceneUpdated(current, scene));
    const onSceneCreated = (scene: Scene) => {
      setScenes((current) => applySceneCreated(current, scene));
      setActiveSceneId((current) => current ?? scene.id);
    };
    const onSceneDeleted = ({ sceneId }: { sceneId: string }) => {
      const result = applySceneDeleted(
        {
          scenes: scenesRef.current,
          tokens: tokensRef.current,
          activeSceneId: activeSceneIdRef.current,
        },
        sceneId
      );
      setScenes(result.scenes);
      setTokens(result.tokens);
      setActiveSceneId(result.activeSceneId);
      setSelectedTokenIds((current) =>
        current.filter((tokenId) => result.tokens.some((token) => token.id === tokenId))
      );
      setSelectedTokenIdState((current) =>
        current && result.tokens.some((token) => token.id === current) ? current : null
      );
    };
    const onSceneTemplates = ({
      sceneId,
      templates,
    }: {
      sceneId: string;
      templates: Scene["templates"];
    }) =>
      setScenes((current) =>
        current.map((scene) => (scene.id === sceneId ? { ...scene, templates } : scene))
      );
    const onSceneWalls = ({ sceneId, walls }: { sceneId: string; walls: Scene["walls"] }) =>
      setScenes((current) =>
        current.map((scene) => (scene.id === sceneId ? { ...scene, walls } : scene))
      );
    const onSceneProps = ({ sceneId, props }: { sceneId: string; props: Scene["props"] }) =>
      setScenes((current) =>
        current.map((scene) => (scene.id === sceneId ? { ...scene, props } : scene))
      );
    const onSceneDrawings = ({
      sceneId,
      drawings,
    }: {
      sceneId: string;
      drawings: Scene["drawings"];
    }) =>
      setScenes((current) =>
        current.map((scene) => (scene.id === sceneId ? { ...scene, drawings } : scene))
      );
    const onScenesReordered = (nextScenes: Scene[]) => setScenes(nextScenes);
    const onChatMessage = (message: ChatMessage) => {
      setMessages((current) => applyChatMessage(current, message));
      if (
        message.type === "roll" &&
        message.data &&
        "total" in message.data &&
        !message.data.concealed
      ) {
        onRollRevealedRef.current?.({
          messageId: message.id,
          result: message.data,
          roller: message.authorName,
          userId: message.userId,
        });
      }
    };
    const onInitiativeUpdated = (payload: {
      entries: InitiativeEntry[];
      round: number;
      turnIndex: number;
      canUndoTurn?: boolean;
      undoTurnLabel?: string | null;
      undoTurnKind?: "turn" | "round" | null;
      version?: string;
    }) => {
      initiativeVersionRef.current = payload.version;
      setInitiative(payload.entries);
      setRound(payload.round);
      setTurnIndex(payload.turnIndex);
      setCanUndoTurn(Boolean(payload.canUndoTurn));
      setUndoTurnLabel(payload.undoTurnLabel ?? null);
      setUndoTurnKind(payload.undoTurnKind ?? null);
    };
    const onAudioState = (payload: { campaignId: string; state: CampaignAudioState }) => {
      if (payload.campaignId === campaignId) setAudioState(payload.state);
    };
    const onAudioTracks = (payload: { campaignId: string; tracks: CampaignAudioTrack[] }) => {
      if (payload.campaignId === campaignId) setAudioTracks(payload.tracks);
    };
    const onPointer = (payload: PointerMarker) => {
      setRemotePointers((current) => ({
        ...current,
        [payload.userId]: { ...payload, ts: Date.now() },
      }));
      const existing = pointerTimers.current.get(payload.userId);
      if (existing) window.clearTimeout(existing);
      const timer = window.setTimeout(() => {
        setRemotePointers((current) => {
          const next = { ...current };
          delete next[payload.userId];
          return next;
        });
        pointerTimers.current.delete(payload.userId);
      }, 3000);
      pointerTimers.current.set(payload.userId, timer);
    };
    const onPointerHide = (payload: { userId: string }) => {
      const timer = pointerTimers.current.get(payload.userId);
      if (timer) window.clearTimeout(timer);
      pointerTimers.current.delete(payload.userId);
      setRemotePointers((current) => {
        const next = { ...current };
        delete next[payload.userId];
        return next;
      });
    };
    const onCharacterUpdated = (payload: {
      characterId: string;
      summary: CharacterRecord["summary"];
      name: string;
      data?: CharacterRecord["data"];
      revision?: number;
    }) => setCharacters((current) => applyCharacterUpdated(current, payload));
    const onCharacterCreated = (payload: { character: CharacterRecord }) =>
      setCharacters((current) => applyCharacterCreated(current, payload.character));
    const onCharacterRemoved = ({ characterId }: { characterId: string }) =>
      setCharacters((current) => current.filter((character) => character.id !== characterId));
    const onRevision = ({ revision }: { revision: number }) => {
      const action = revisionAction(revisionRef.current, revision);
      if (action === "ignore") return;
      if (action === "apply") {
        revisionRef.current = revision;
        return;
      }
      if (!refreshingRef.current) {
        refreshingRef.current = true;
        void refreshTable().finally(() => {
          refreshingRef.current = false;
        });
      }
    };
    const onError = (payload: { message: string }) => toast(payload.message, "error");

    socket.on("presence:update", onPresence);
    socket.on("token:moved", onTokenMoved);
    socket.on("token:created", onTokenCreated);
    socket.on("token:updated", onTokenUpdated);
    socket.on("token:deleted", onTokenDeleted);
    socket.on("fog:updated", onFogUpdated);
    socket.on("scene:activated", onSceneActivated);
    socket.on("scene:updated", onSceneUpdated);
    socket.on("scene:created", onSceneCreated);
    socket.on("scene:deleted", onSceneDeleted);
    socket.on("scene:templates", onSceneTemplates);
    socket.on("scene:walls", onSceneWalls);
    socket.on("scene:props", onSceneProps);
    socket.on("scene:drawings", onSceneDrawings);
    socket.on("scenes:reordered", onScenesReordered);
    socket.on("chat:message", onChatMessage);
    socket.on("initiative:updated", onInitiativeUpdated);
    socket.on("audio:state", onAudioState);
    socket.on("audio:tracks", onAudioTracks);
    socket.on("pointer:show", onPointer);
    socket.on("pointer:hide", onPointerHide);
    socket.on("character:updated", onCharacterUpdated);
    socket.on("character:created", onCharacterCreated);
    socket.on("character:removed", onCharacterRemoved);
    socket.on("campaign:revision", onRevision);
    socket.on("error:toast", onError);

    return () => {
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      document.removeEventListener("visibilitychange", onVisibility);
      socket.off("presence:update", onPresence);
      socket.off("token:moved", onTokenMoved);
      socket.off("token:created", onTokenCreated);
      socket.off("token:updated", onTokenUpdated);
      socket.off("token:deleted", onTokenDeleted);
      socket.off("fog:updated", onFogUpdated);
      socket.off("scene:activated", onSceneActivated);
      socket.off("scene:updated", onSceneUpdated);
      socket.off("scene:created", onSceneCreated);
      socket.off("scene:deleted", onSceneDeleted);
      socket.off("scene:templates", onSceneTemplates);
      socket.off("scene:walls", onSceneWalls);
      socket.off("scene:props", onSceneProps);
      socket.off("scene:drawings", onSceneDrawings);
      socket.off("scenes:reordered", onScenesReordered);
      socket.off("chat:message", onChatMessage);
      socket.off("initiative:updated", onInitiativeUpdated);
      socket.off("audio:state", onAudioState);
      socket.off("audio:tracks", onAudioTracks);
      socket.off("pointer:show", onPointer);
      socket.off("pointer:hide", onPointerHide);
      socket.off("character:updated", onCharacterUpdated);
      socket.off("character:created", onCharacterCreated);
      socket.off("character:removed", onCharacterRemoved);
      socket.off("campaign:revision", onRevision);
      socket.off("error:toast", onError);
      leaveCampaignRoom();
      for (const timer of pointerTimersAtMount.values()) window.clearTimeout(timer);
      pointerTimersAtMount.clear();
    };
  }, [campaignId, toast, refreshTable]);

  return {
    scenes,
    setScenes,
    tokens,
    setTokens,
    characters,
    setCharacters,
    activeSceneId,
    setActiveSceneId,
    messages,
    initiative,
    round,
    turnIndex,
    canUndoTurn,
    undoTurnLabel,
    undoTurnKind,
    initiativeVersionRef,
    audioTracks,
    setAudioTracks,
    audioState,
    presence,
    selectedTokenId,
    setSelectedTokenId,
    selectedTokenIds,
    selectToken,
    selectTokens,
    remotePointers: Object.values(remotePointers),
    connectionStatus,
    refreshTable,
  };
}
