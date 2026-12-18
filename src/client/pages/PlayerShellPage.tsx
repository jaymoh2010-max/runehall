import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import "../styles.play-header.css";
import {
  ArrowLeft,
  BookOpen,
  Dices,
  Ellipsis,
  ExternalLink,
  LayoutGrid,
  MessageSquare,
  Music,
  ScrollText,
  Smartphone,
  Users,
  X,
} from "lucide-react";
import type {
  CampaignSchedule,
  CampaignSummary,
  CampaignTable,
  DiceRollMeta,
  JournalEntry,
  PublicUser,
  RollResult,
  Token,
} from "../../shared/types";
import { emptySchedule } from "../../shared/sessionSchedule";
import { favoriteRollMeta, favoritesFromPlay } from "../../shared/favorites";
import { PLAYER_POINTER_COLORS, pointerInitials } from "../../shared/pointer";
import { api } from "../api";
import { errorMessage, useSession, useToasts } from "../stores";
import { getSocket } from "../socket";
import { useCampaignTable } from "../components/table/useCampaignTable";
import { ChatPanel } from "../components/table/ChatPanel";
import { SoundPanel } from "../components/table/SoundPanel";
import { PlayerMap } from "../components/play/PlayerMap";
import { PlayerSheetPanel, type SheetRollOptions } from "../components/play/PlayerSheetPanel";
import { JournalBody } from "../components/JournalBody";
import { SessionScheduleCard } from "../components/campaign/SessionScheduleCard";
import { HighContrastToggle } from "../components/HighContrastToggle";
import { MapScreenReaderSummary } from "../components/table/MapScreenReaderSummary";
import { ThrallSheet, type ThrallRollHandler } from "../components/table/ThrallSheet";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingScreen,
  PageEyebrow,
  Spinner,
} from "../components/ui";

type ShellTab = "map" | "sheet" | "chat" | "handouts";

const TABS: { id: ShellTab; label: string; icon: React.ReactNode }[] = [
  { id: "map", label: "Map", icon: <LayoutGrid size={20} /> },
  { id: "sheet", label: "Sheet", icon: <BookOpen size={20} /> },
  { id: "chat", label: "Chat", icon: <MessageSquare size={20} /> },
  { id: "handouts", label: "Handouts", icon: <ScrollText size={20} /> },
];

export function PlayerShellPage() {
  const { id } = useParams<{ id: string }>();
  const user = useSession((state) => state.user);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [initial, setInitial] = useState<CampaignTable | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = "Play · Runehall";
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api<{ campaigns: CampaignSummary[] }>("/api/campaigns")
      .then((result) => {
        if (!cancelled) setCampaigns(result.campaigns);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!id) return;
    setInitial(null);
    setError("");
    if (!campaigns.some((campaign) => campaign.id === id)) return;
    let cancelled = false;
    setLoading(true);
    api<CampaignTable>(`/api/campaigns/${id}/table`)
      .then((result) => {
        if (!cancelled) setInitial(result);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [campaigns, id]);

  if (!user) return null;
  if (loading && !initial) return <LoadingScreen label="Opening the player table…" />;
  if (error && !initial) {
    return (
      <div className="page">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }
  if (!id) {
    return <CampaignPicker campaigns={campaigns} user={user} loading={loading} />;
  }
  if (!initial) {
    return (
      <div className="page">
        <ErrorState
          message="That campaign is not available to your account."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  return (
    <PlayerShell key={initial.campaign.id} initial={initial} campaigns={campaigns} user={user} />
  );
}

function CampaignPicker({
  campaigns,
  user,
  loading,
}: {
  campaigns: CampaignSummary[];
  user: PublicUser;
  loading: boolean;
}) {
  return (
    <div className="play-picker">
      <header className="play-picker-head">
        <Link to="/campaigns" className="brand">
          <img src="/rune.svg" alt="" />
          <span className="brand-word">
            Rune<span>hall</span>
          </span>
        </Link>
        <Link className="btn btn-ghost btn-md" to="/campaigns">
          <ArrowLeft size={15} /> Desktop view
        </Link>
      </header>
      <main className="play-picker-main">
        <PageEyebrow>
          <Smartphone size={12} /> Phone view
        </PageEyebrow>
        <h1>Pick a table.</h1>
        <p className="sub">
          A phone-first seat for the map, your sheet, table chat, and handouts. GM authoring stays
          on the desktop table.
        </p>
        {loading ? <Spinner label="Finding your campaigns…" /> : null}
        {!loading && campaigns.length === 0 ? (
          <EmptyState
            icon={<Users size={28} />}
            title="No campaigns yet"
            description="Join or create a campaign from My Campaigns first."
            action={
              <Link className="btn btn-primary btn-md" to="/campaigns">
                Open My Campaigns
              </Link>
            }
          />
        ) : null}
        <div className="play-picker-list">
          {campaigns.map((campaign) => (
            <Link className="play-picker-card" to={`/play/${campaign.id}`} key={campaign.id}>
              <div>
                <strong>{campaign.name}</strong>
                <span>
                  {campaign.role === "gm" ? "Game Master" : "Player"} · {campaign.memberCount}{" "}
                  {campaign.memberCount === 1 ? "seat" : "seats"}
                </span>
              </div>
              <Smartphone size={18} />
            </Link>
          ))}
        </div>
        <p className="tiny muted">Signed in as {user.displayName}.</p>
      </main>
    </div>
  );
}

function PlayerShell({
  initial,
  campaigns,
  user,
}: {
  initial: CampaignTable;
  campaigns: CampaignSummary[];
  user: PublicUser;
}) {
  const navigate = useNavigate();
  const toast = useToasts((state) => state.push);
  const {
    scenes,
    tokens,
    setTokens,
    characters,
    activeSceneId,
    messages,
    initiative,
    round,
    turnIndex,
    presence,
    selectedTokenId,
    setSelectedTokenId,
    selectedTokenIds,
    selectTokens,
    remotePointers,
    connectionStatus,
    audioTracks,
    setAudioTracks,
    audioState,
  } = useCampaignTable({ initial, campaignId: initial.campaign.id, toast });
  const [tab, setTab] = useState<ShellTab>("map");
  const [soundOpen, setSoundOpen] = useState(false);
  const viewOptions = useRef<HTMLDetailsElement>(null);
  const [schedule, setSchedule] = useState<CampaignSchedule>(initial.schedule ?? emptySchedule());
  const [journal, setJournal] = useState<JournalEntry[]>(initial.journal);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
  const [tokenSheetOpen, setTokenSheetOpen] = useState(false);
  const online = connectionStatus === "online";

  const myCharacters = useMemo(
    () => characters.filter((character) => character.userId === user.id),
    [characters, user.id]
  );
  const activeCharacter =
    characters.find((character) => character.id === selectedCharacterId) ?? myCharacters[0] ?? null;
  const favorites = favoritesFromPlay(activeCharacter?.data.play);
  const activeScene = scenes.find((scene) => scene.id === activeSceneId) ?? scenes[0] ?? null;
  const sceneTokens = activeScene ? tokens.filter((token) => token.sceneId === activeScene.id) : [];
  const selectedToken = sceneTokens.find((token) => token.id === selectedTokenId) ?? null;
  const pointerColor =
    presence.find((entry) => entry.userId === user.id)?.color ?? PLAYER_POINTER_COLORS[0];

  const selectTokenFromMap = (id: string | null, _additive?: boolean) => {
    setSelectedTokenId(id);
    setTokenSheetOpen(Boolean(id));
  };
  // Keyboard selection keeps focus on the map so arrow keys can move an owned
  // token without the token-sheet focus trap intercepting them.
  const selectTokenFromKeyboard = (id: string) => {
    setSelectedTokenId(id);
    setTokenSheetOpen(false);
  };

  useEffect(() => {
    const socket = getSocket();
    const upsert = (entry: JournalEntry) => {
      if (!entry.visible) return;
      setJournal((current) => [entry, ...current.filter((existing) => existing.id !== entry.id)]);
    };
    const remove = ({ entryId }: { entryId: string }) => {
      setJournal((current) => current.filter((entry) => entry.id !== entryId));
    };
    const onDeleted = ({ campaignId }: { campaignId: string }) => {
      if (campaignId !== initial.campaign.id) return;
      toast("That campaign was deleted.", "info");
      navigate("/play");
    };
    const onScheduleUpdated = (next: CampaignSchedule) => {
      if (next) setSchedule(next);
    };
    socket.on("schedule:updated", onScheduleUpdated);
    socket.on("journal:created", upsert);
    socket.on("journal:updated", upsert);
    socket.on("journal:deleted", remove);
    socket.on("campaign:deleted", onDeleted);
    return () => {
      socket.off("schedule:updated", onScheduleUpdated);
      socket.off("journal:created", upsert);
      socket.off("journal:updated", upsert);
      socket.off("journal:deleted", remove);
      socket.off("campaign:deleted", onDeleted);
    };
  }, [initial.campaign.id, navigate, toast]);

  useEffect(() => {
    const socket = getSocket();
    const refreshOnConnect = () => {
      void Promise.all([
        api<CampaignTable>(`/api/campaigns/${initial.campaign.id}/table`).then((table) =>
          setJournal(table.journal)
        ),
        api<{ schedule: CampaignSchedule }>(`/api/campaigns/${initial.campaign.id}/schedule`).then(
          (result) => setSchedule(result.schedule ?? emptySchedule())
        ),
      ]).catch(() => {
        // The next reconnect or table refresh will retry.
      });
    };
    socket.on("connect", refreshOnConnect);
    if (socket.connected) refreshOnConnect();
    return () => {
      socket.off("connect", refreshOnConnect);
    };
  }, [initial.campaign.id]);

  const sendChat = (content: string, gmOnly: boolean) => {
    if (!online) {
      toast("Reconnect before sending a message.", "error");
      return;
    }
    getSocket().emit("chat:send", {
      campaignId: initial.campaign.id,
      content,
      visibility: gmOnly ? "gm" : "all",
    });
  };

  const rollDice = (
    formula: string,
    label: string,
    dc: number | null,
    gmOnly: boolean,
    requestId?: string | null,
    upgradeSuccess?: boolean,
    onResult?: (result: RollResult) => void,
    meta?: DiceRollMeta,
    characterId?: string | null
  ) => {
    if (!online) {
      toast("Reconnect before rolling.", "error");
      return;
    }
    getSocket().emit(
      "dice:roll",
      {
        campaignId: initial.campaign.id,
        formula,
        label,
        dc,
        visibility: gmOnly ? "gm" : "all",
        requestId: requestId ?? null,
        upgradeSuccess: upgradeSuccess === true,
        ...(characterId ? { characterId } : {}),
        ...(meta?.targetTokenIds?.length ? { targetTokenIds: meta.targetTokenIds } : {}),
        ...(meta?.rollKind ? { rollKind: meta.rollKind } : {}),
        ...(meta?.damage ? { damage: meta.damage } : {}),
      },
      (message) => {
        if (!message) {
          toast("That roll could not be made.", "error");
          return;
        }
        if (message.data && "total" in message.data) {
          toast(
            `${label}: ${message.data.total}${message.data.degree ? ` · ${message.data.degree.replace("-", " ")}` : ""}`,
            "success"
          );
          onResult?.(message.data);
        }
      }
    );
  };

  // Sheet rolls stay on the Sheet tab (the result arrives as a toast and in
  // chat) so a Strike can be followed by damage without switching tabs.
  const rollFromSheet = (formula: string, label: string, options: SheetRollOptions = {}) => {
    rollDice(
      formula,
      label,
      null,
      false,
      null,
      options.upgradeSuccess,
      undefined,
      options.meta,
      activeCharacter?.id ?? null
    );
  };

  const moveToken = (tokenId: string, x: number, y: number) => {
    if (!activeScene || !online) return;
    setTokens((current) =>
      current.map((token) => (token.id === tokenId ? { ...token, x, y } : token))
    );
    getSocket().emit("token:move", {
      campaignId: initial.campaign.id,
      sceneId: activeScene.id,
      tokenId,
      x,
      y,
    });
  };

  const openCharacter = (characterId: string) => {
    // Players can see party sheets at the table, but rolls from the player
    // shell always belong to one of their own characters.
    if (!myCharacters.some((character) => character.id === characterId)) return;
    setSelectedCharacterId(characterId);
    setTab("sheet");
    setSelectedTokenId(null);
  };

  const switchCampaign = (campaignId: string) => {
    if (campaignId === initial.campaign.id) return;
    navigate(`/play/${campaignId}`);
  };

  return (
    <div className="play-shell">
      <header className="play-header">
        <Link to="/campaigns" className="play-home" aria-label="Back to My Campaigns">
          <img src="/rune.svg" alt="" />
        </Link>
        <div className="play-header-copy">
          <h1 className={campaigns.length > 1 ? "sr-only" : undefined}>{initial.campaign.name}</h1>
          {campaigns.length > 1 ? (
            <select
              className="play-campaign-select"
              value={initial.campaign.id}
              aria-label="Switch campaign"
              onChange={(event) => switchCampaign(event.target.value)}
            >
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
          ) : null}
          <span className="play-eyebrow">
            {initiative.length
              ? turnIndex >= 0
                ? `Round ${round} · Turn ${turnIndex + 1}`
                : `Round ${round} · Waiting for the GM`
              : "Player table"}
          </span>
        </div>
        <HighContrastToggle className="play-header-button" />
        <details className="action-disclosure" ref={viewOptions}>
          <summary className="play-header-button" aria-label="View options" title="View options">
            <Ellipsis size={18} />
          </summary>
          <div className="action-disclosure-panel">
            <Button
              size="sm"
              icon={<Music size={15} />}
              onClick={() => {
                if (viewOptions.current) {
                  viewOptions.current.open = false;
                  viewOptions.current.querySelector("summary")?.focus();
                }
                setSoundOpen((open) => !open);
              }}
            >
              {soundOpen ? "Hide soundtrack" : "Soundtrack"}
            </Button>
            <Link className="btn btn-secondary btn-sm" to={`/campaigns/${initial.campaign.id}`}>
              <ExternalLink size={15} /> Desktop view
            </Link>
          </div>
        </details>
        <div className="play-soundtrack" hidden={!soundOpen}>
          <SoundPanel
            campaignId={initial.campaign.id}
            isGm={false}
            tracks={audioTracks}
            state={audioState}
            onTracksChange={setAudioTracks}
            defaultOpen
          />
        </div>
      </header>

      <main className="play-main">
        {tab === "map" ? (
          <div className="play-map-wrap">
            {activeScene ? (
              <PlayerMap
                campaignId={initial.campaign.id}
                mapLayersEnabled={initial.campaign.mapLayersEnabled ?? true}
                mapLayers={initial.campaign.mapLayers}
                scene={activeScene}
                tokens={sceneTokens}
                characters={characters}
                userId={user.id}
                selectedTokenId={selectedTokenId}
                selectedTokenIds={selectedTokenIds}
                remotePointers={remotePointers}
                pointerColor={pointerColor}
                selfPointerLabel={pointerInitials(user.displayName, false)}
                online={online}
                onSelectToken={selectTokenFromMap}
                onKeyboardSelectToken={selectTokenFromKeyboard}
                onSelectTokens={selectTokens}
                onOpenCharacter={openCharacter}
                onMoveToken={moveToken}
                onPointer={() => undefined}
                onPointerEnd={() => undefined}
              />
            ) : (
              <EmptyState
                icon={<LayoutGrid size={28} />}
                title="No scene yet"
                description="The GM has not opened a scene for this table."
              />
            )}
            {initiative.length ? (
              <div className="play-round-chip">
                <Dices size={14} /> {initiative.length} in initiative
              </div>
            ) : null}
            <MapScreenReaderSummary
              sceneName={activeScene?.name ?? "No scene"}
              width={activeScene?.width ?? 0}
              height={activeScene?.height ?? 0}
              gridSize={activeScene?.gridSize ?? 70}
              tokens={sceneTokens}
              isGm={false}
              selectedTokenId={selectedTokenId}
              initiative={initiative}
              round={round}
              turnIndex={turnIndex}
            />
          </div>
        ) : null}

        {tab === "sheet" ? (
          <div className="play-panel-scroll">
            {schedule.nextSessionAt || initial.campaign.role === "gm" ? (
              <SessionScheduleCard
                campaignId={initial.campaign.id}
                schedule={schedule}
                isGm={initial.campaign.role === "gm"}
                userId={user.id}
                onScheduleChange={setSchedule}
                compact
              />
            ) : null}
            {myCharacters.length > 1 ? (
              <label className="play-character-picker">
                <span>Character</span>
                <select
                  value={activeCharacter?.id ?? ""}
                  onChange={(event) => setSelectedCharacterId(event.target.value)}
                >
                  {myCharacters.map((character) => (
                    <option key={character.id} value={character.id}>
                      {character.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <PlayerSheetPanel
              character={activeCharacter}
              onRoll={rollFromSheet}
              favorites={favorites}
              campaignUrl={`/campaigns/${initial.campaign.id}?tab=party`}
              online={online}
              onFavoriteRoll={(roll) =>
                rollDice(
                  roll.formula,
                  roll.label,
                  null,
                  false,
                  null,
                  roll.upgradeSuccess,
                  undefined,
                  favoriteRollMeta(roll),
                  activeCharacter?.id ?? null
                )
              }
            />
          </div>
        ) : null}

        {tab === "chat" ? (
          <div className="play-panel-scroll play-chat-panel">
            <ChatPanel
              messages={messages}
              presence={presence}
              user={user}
              isGm={false}
              onSend={sendChat}
              onRoll={(formula, label, dc, gmOnly, requestId, options) =>
                rollDice(
                  formula,
                  label,
                  dc,
                  gmOnly,
                  requestId,
                  options?.upgradeSuccess,
                  undefined,
                  options?.meta
                )
              }
              onRequest={() => undefined}
              disabled={!online}
            />
          </div>
        ) : null}

        {tab === "handouts" ? (
          <div className="play-panel-scroll">
            <div className="play-panel-head">
              <div>
                <PageEyebrow>Shared at the table</PageEyebrow>
                <h2>Handouts</h2>
              </div>
              <Badge tone="gold">{journal.length}</Badge>
            </div>
            {journal.length ? (
              <div className="play-handout-list">
                {journal.map((entry) => (
                  <article className="play-handout" key={entry.id}>
                    <header>
                      <div>
                        <strong>{entry.title}</strong>
                        <span>
                          {entry.kind === "handout" ? "Handout" : "Note"}
                          {entry.authorName ? ` · ${entry.authorName}` : ""}
                        </span>
                      </div>
                    </header>
                    {entry.attachments.length ? (
                      <div className="handout-gallery">
                        {entry.attachments.map((attachment) => (
                          <a
                            key={attachment.id}
                            className="handout-thumb"
                            href={attachment.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <img src={attachment.url} alt={attachment.name} loading="lazy" />
                            <span>{attachment.name}</span>
                          </a>
                        ))}
                      </div>
                    ) : null}
                    <JournalBody content={entry.content} />
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<ScrollText size={28} />}
                title="No handouts yet"
                description="Visible notes and handouts from the GM will appear here."
              />
            )}
          </div>
        ) : null}
      </main>

      <nav className="play-tabs" aria-label="Phone view sections">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={tab === entry.id ? "is-active" : ""}
            aria-current={tab === entry.id ? "page" : undefined}
            onClick={() => {
              setTab(entry.id);
              setTokenSheetOpen(false);
              if (entry.id !== "map") setSelectedTokenId(null);
            }}
          >
            {entry.icon}
            <span>{entry.label}</span>
          </button>
        ))}
      </nav>

      {selectedToken && tokenSheetOpen && tab === "map" ? (
        <TokenSheet
          token={selectedToken}
          canRoll={selectedToken.ownerId === user.id || initial.campaign.role === "gm"}
          onRoll={rollDice}
          onClose={() => {
            setTokenSheetOpen(false);
            setSelectedTokenId(null);
          }}
          onOpenCharacter={
            selectedToken.characterId &&
            myCharacters.some((character) => character.id === selectedToken.characterId)
              ? () => openCharacter(selectedToken.characterId!)
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

function TokenSheet({
  token,
  canRoll,
  onRoll,
  onClose,
  onOpenCharacter,
}: {
  token: Token;
  canRoll: boolean;
  onRoll: ThrallRollHandler;
  onClose: () => void;
  onOpenCharacter?: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = sheetRef.current;
    const focusable = node
      ? Array.from(
          node.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          )
        )
      : [];
    // The pointer event that opened the sheet can focus the token after this
    // effect runs. Focus on the next frame so keyboard users land inside.
    const frame = requestAnimationFrame(() => focusable[0]?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, []);

  const percent =
    token.hpCurrent !== null && token.hpMax && token.hpMax > 0
      ? Math.max(0, Math.min(100, Math.round((token.hpCurrent / token.hpMax) * 100)))
      : 100;
  return (
    <div
      ref={sheetRef}
      className="play-token-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={`${token.name} details`}
      tabIndex={-1}
    >
      <div className="play-token-grab" />
      <div className="play-token-head">
        <div>
          <span className="play-eyebrow">
            {token.thrall ? "Temporary thrall" : token.characterId ? "Character" : "Token"}
          </span>
          <h2>{token.name}</h2>
        </div>
        <button
          type="button"
          className="play-icon-button"
          aria-label="Close token details"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      {token.thrall ? (
        <ThrallSheet token={token} canRoll={canRoll} onRoll={onRoll} />
      ) : (
        <>
          <div className="play-token-hp">
            <span>
              HP {token.hpCurrent ?? "-"} / {token.hpMax ?? "-"}
            </span>
            <div className="play-hp-bar">
              <span style={{ width: `${percent}%` }} />
            </div>
          </div>
          <div className="play-token-facts">
            <div>
              <span>AC</span>
              <strong>{token.ac ?? "-"}</strong>
            </div>
            <div>
              <span>Size</span>
              <strong>{token.size}</strong>
            </div>
            <div>
              <span>Conditions</span>
              <strong>{token.conditions.length ? token.conditions.length : "None"}</strong>
            </div>
          </div>
          {token.conditions.length ? (
            <div className="chip-row">
              {token.conditions.map((condition, index) => (
                <Badge tone="gold" key={`${condition.name}-${index}`}>
                  {condition.name}
                  {condition.value ? ` ${condition.value}` : ""}
                </Badge>
              ))}
            </div>
          ) : null}
          {onOpenCharacter ? (
            <Button variant="primary" size="lg" block onClick={onOpenCharacter}>
              Open sheet
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
