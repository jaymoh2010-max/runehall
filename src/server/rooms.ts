export function room(campaignId: string): string {
  return `campaign:${campaignId}`;
}

export function gmRoom(campaignId: string): string {
  return `gm:${campaignId}`;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/** A private room scoped to one signed-in user in one campaign. */
export function campaignUserRoom(campaignId: string, userId: string): string {
  return `user:${userId}:campaign:${campaignId}`;
}
