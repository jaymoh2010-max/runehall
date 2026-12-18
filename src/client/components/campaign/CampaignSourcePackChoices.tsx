import { CAMPAIGN_SOURCE_PACKS } from "../../../shared/content";
import type { CampaignSourcePack } from "../../../shared/types";
import { Checkbox } from "../ui";

export function CampaignSourcePackChoices({
  value,
  onChange,
  disabled,
}: {
  value: CampaignSourcePack[];
  onChange: (value: CampaignSourcePack[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="stack" role="group" aria-label="Additional source packs">
      <div>
        <strong>Additional source packs</strong>
        <p className="tiny muted">
          Enable any combination. These packs add character options from their sources, including
          options published before the remaster.
        </p>
      </div>
      {CAMPAIGN_SOURCE_PACKS.map(({ id, label }) => (
        <Checkbox
          key={id}
          label={label}
          checked={value.includes(id)}
          disabled={disabled}
          onChange={(checked) =>
            onChange(checked ? [...value, id] : value.filter((pack) => pack !== id))
          }
        />
      ))}
    </div>
  );
}
