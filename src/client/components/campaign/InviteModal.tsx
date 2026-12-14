import { useEffect, useMemo, useState } from "react";
import { Copy, KeyRound, Link2, QrCode, Share2, UserPlus } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api, copyText } from "../../api";
import { errorMessage, useSession, useToasts } from "../../stores";
import { Badge, Button, Input, Modal } from "../ui";

interface InviteModalProps {
  open: boolean;
  onClose: () => void;
  campaign: { id: string; name: string; inviteCode: string } | null;
}

interface NetworkInfo {
  addresses: { name: string; address: string }[];
  port: number;
}

export function InviteModal({ open, onClose, campaign }: InviteModalProps) {
  const toast = useToasts((state) => state.push);
  const user = useSession((state) => state.user);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [networkError, setNetworkError] = useState("");
  const [hallInvite, setHallInvite] = useState("");
  const [hallInviteBusy, setHallInviteBusy] = useState(false);
  const [hallInviteError, setHallInviteError] = useState("");

  useEffect(() => {
    if (!open) return;
    setNetworkError("");
    api<NetworkInfo>("/api/system/network")
      .then(setNetwork)
      .catch((err) => setNetworkError(errorMessage(err)));
  }, [open]);

  useEffect(() => {
    setHallInvite("");
    setHallInviteError("");
  }, [campaign?.id]);

  const links = useMemo(() => {
    if (!campaign) return { primary: "", lan: [] as string[], current: "", isLoopback: false };
    const code = campaign.inviteCode;
    const origin = window.location.origin;
    const current = `${origin}/join/${encodeURIComponent(code)}`;
    const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    const protocol = window.location.protocol;
    const port = window.location.port ? `:${window.location.port}` : "";
    const lan =
      isLoopback && network
        ? network.addresses.map(
            (entry) => `${protocol}//${entry.address}${port}/join/${encodeURIComponent(code)}`
          )
        : [];
    return { primary: lan[0] || current, lan, current, isLoopback };
  }, [campaign, network]);

  if (!campaign) return null;

  const copy = async (value: string, label: string) => {
    const copied = await copyText(value);
    toast(
      copied ? `${label} copied.` : "Could not copy. Select the text and copy it manually.",
      copied ? "success" : "error"
    );
  };

  const createHallInvite = async () => {
    setHallInviteBusy(true);
    setHallInviteError("");
    try {
      const result = await api<{ invite: { code: string } }>("/api/admin/invites", {
        method: "POST",
        body: { note: `Campaign invite: ${campaign.name}`, expiresInDays: 14 },
      });
      setHallInvite(result.invite.code);
      toast("Hall registration invite created.", "success");
    } catch (err) {
      setHallInviteError(errorMessage(err));
    } finally {
      setHallInviteBusy(false);
    }
  };

  const baseOrigin = links.primary.replace(/\/join\/[^/]+$/, "");
  const hallInviteLink = hallInvite
    ? `${baseOrigin}/register?invite=${encodeURIComponent(hallInvite)}&from=${encodeURIComponent(
        `/join/${campaign.inviteCode}`
      )}`
    : "";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite players"
      subtitle={`Grow the table for ${campaign.name}.`}
      wide
    >
      <div className="invite-modal">
        <div className="invite-modal-hero">
          <div className="invite-modal-icon">
            <UserPlus size={22} />
          </div>
          <div>
            <h3>Send them a seat</h3>
            <p>
              New players will create an account or sign in, then choose or create a character
              before joining the campaign.
            </p>
          </div>
        </div>

        <div className="invite-block">
          <div className="row-between">
            <div>
              <span className="field-label">Campaign invite link</span>
              <p className="tiny muted">The easiest option for friends.</p>
            </div>
            <Badge tone="gold">Recommended</Badge>
          </div>
          <div className="invite-field-row">
            <Input
              readOnly
              aria-label="Campaign invite link"
              value={links.primary}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              variant="primary"
              icon={<Copy size={14} />}
              onClick={() => copy(links.primary, "Campaign invite link")}
            >
              Copy
            </Button>
          </div>
          {links.lan.length > 1 ? (
            <div className="invite-lan-list">
              <span className="tiny muted">Other network addresses:</span>
              {links.lan.slice(1).map((link) => (
                <button key={link} type="button" onClick={() => copy(link, "Campaign invite link")}>
                  <Link2 size={12} /> {link}
                </button>
              ))}
            </div>
          ) : null}
          {links.isLoopback ? (
            links.lan.length ? (
              <p className="invite-note">
                This link uses a local network address. Friends must be on the same network or
                connected to your VPN.
              </p>
            ) : network ? (
              <p className="invite-note">
                No LAN address was detected. This localhost link will only work on this machine.
                Connect to your network or use your machine&apos;s LAN address before sharing.
              </p>
            ) : (
              <p className="invite-note">Finding a shareable local network address…</p>
            )
          ) : null}
        </div>

        <div className="invite-qr-card">
          <div className="invite-qr-art" role="img" aria-label="Campaign invite QR code">
            <QRCodeSVG
              value={links.primary}
              size={168}
              level="M"
              bgColor="#ffffff"
              fgColor="#10151d"
              marginSize={4}
              title="Campaign invite QR code"
            />
          </div>
          <div>
            <div className="row" style={{ gap: 7 }}>
              <QrCode size={15} />
              <strong>Scan to join</strong>
            </div>
            <p className="tiny muted">
              Point a phone camera at the code. The player still creates or signs in to an account;
              there is no guest mode.
            </p>
            {links.isLoopback && !links.lan.length ? (
              <p className="invite-note">
                This QR currently points at localhost. Use a LAN address or your public URL before
                sharing it with a phone.
              </p>
            ) : null}
          </div>
        </div>

        <div className="invite-block invite-hall-invite">
          <div className="row-between">
            <div>
              <span className="field-label">Invite-only hall?</span>
              <p className="tiny muted">
                A campaign link does not replace the hall&apos;s registration invite.
              </p>
            </div>
            {user?.isAdmin ? <Badge tone="violet">Host</Badge> : null}
          </div>
          {user?.isAdmin ? (
            hallInvite ? (
              <>
                <div className="invite-field-row">
                  <Input
                    readOnly
                    value={hallInviteLink}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    variant="primary"
                    icon={<Copy size={14} />}
                    onClick={() => copy(hallInviteLink, "New-player link")}
                  >
                    Copy
                  </Button>
                </div>
                <p className="invite-note">
                  Single-use hall invite for one new account. It expires in 14 days and returns the
                  player to this campaign after registration.
                </p>
                <div className="invite-code-line">
                  <KeyRound size={13} /> Hall code: <strong>{hallInvite}</strong>
                </div>
              </>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                icon={<KeyRound size={14} />}
                loading={hallInviteBusy}
                onClick={() => void createHallInvite()}
              >
                Create a hall invite for one player
              </Button>
            )
          ) : (
            <p className="invite-note">
              Ask the instance host for a hall registration invite code, then send it alongside this
              campaign link.
            </p>
          )}
          {hallInviteError ? <p className="invite-note invite-error">{hallInviteError}</p> : null}
        </div>

        <div className="invite-block">
          <div>
            <span className="field-label">Campaign invite code</span>
            <p className="tiny muted">For players who prefer to enter a code from My Campaigns.</p>
          </div>
          <div className="invite-field-row">
            <Input
              readOnly
              aria-label="Campaign invite code"
              value={campaign.inviteCode}
              onFocus={(event) => event.currentTarget.select()}
              className="invite-code-input"
            />
            <Button
              icon={<Copy size={14} />}
              onClick={() => copy(campaign.inviteCode, "Campaign invite code")}
            >
              Copy code
            </Button>
          </div>
        </div>

        {networkError ? (
          <p className="invite-note">LAN addresses unavailable: {networkError}</p>
        ) : null}

        <div className="invite-modal-foot">
          <p className="tiny muted">
            Players join as members of this campaign. Their campaigns and characters remain under{" "}
            <strong>My Campaigns</strong> until the GM deletes the campaign.
          </p>
          {typeof navigator.share === "function" ? (
            <Button
              variant="ghost"
              icon={<Share2 size={14} />}
              onClick={() =>
                navigator
                  .share({
                    title: `Join ${campaign.name}`,
                    text: `Join our Pathfinder table: ${links.primary}`,
                  })
                  .catch(() => undefined)
              }
            >
              Share
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
