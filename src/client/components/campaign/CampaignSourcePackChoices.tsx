import { CAMPAIGN_SOURCE_PACK_GROUPS, CAMPAIGN_SOURCE_PACKS } from "../../../shared/content";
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
          options published before the remaster, without expanding the whole ruleset.
        </p>
      </div>
      <div className="source-pack-groups">
        {CAMPAIGN_SOURCE_PACK_GROUPS.map((group) => {
          const packs = CAMPAIGN_SOURCE_PACKS.filter((pack) => pack.group === group.id);
          const selectedCount = packs.filter((pack) => value.includes(pack.id)).length;
          return (
            <div className="source-pack-group" role="group" aria-label={group.label} key={group.id}>
              <div className="source-pack-group-head">
                <strong>{group.label}</strong>
                <span className="tiny muted">
                  {selectedCount}/{packs.length}
                </span>
              </div>
              <div className="source-pack-group-list">
                {packs.map(({ id, label }) => (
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
            </div>
          );
        })}
      </div>
    </div>
  );
}
