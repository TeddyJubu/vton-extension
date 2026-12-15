import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Check, Ellipsis, Expand, Sparkles, UserRound, X } from "lucide-react";

export type RailTileAction = "toggle" | "preview" | "extract" | "use-model" | "remove";

/** Card options menu. Lazy-loaded: UI-SDK menu + popup positioning is ~65 KB. */
export default function RailTileMenu({
  index,
  isSelected,
  busy,
  defaultOpen,
  onAction,
}: {
  index: number;
  isSelected: boolean;
  busy: boolean;
  defaultOpen: boolean;
  onAction: (value: RailTileAction) => void;
}) {
  return (
    <Menu defaultOpen={defaultOpen} onAction={(value) => onAction(value as RailTileAction)}>
      <MenuTrigger
        className="rail-tile__more"
        aria-label={`Options for item ${index + 1}`}
        title="More options"
        disabled={busy}
      >
        <Ellipsis aria-hidden="true" />
      </MenuTrigger>
      <MenuContent
        className="rail-tile__menu"
        side="top"
        align="start"
        sideOffset={6}
        collisionPadding={10}
      >
        <MenuItem className="rail-tile__menu-item" value="toggle">
          <MenuItemIcon>
            <Check size={14} aria-hidden="true" />
          </MenuItemIcon>
          {isSelected ? "Remove from try-on" : "Select for try-on"}
        </MenuItem>
        <MenuItem className="rail-tile__menu-item" value="preview">
          <MenuItemIcon>
            <Expand size={14} aria-hidden="true" />
          </MenuItemIcon>
          Preview full image
        </MenuItem>
        <MenuItem
          className="rail-tile__menu-item"
          value="extract"
          data-agent-confirm="Send this wardrobe photo to Muse (Meta) once to identify visible products. Charges may apply."
        >
          <MenuItemIcon>
            <Sparkles size={14} aria-hidden="true" />
          </MenuItemIcon>
          Extract objects
        </MenuItem>
        <MenuItem className="rail-tile__menu-item" value="use-model">
          <MenuItemIcon>
            <UserRound size={14} aria-hidden="true" />
          </MenuItemIcon>
          Use as my photo
        </MenuItem>
        <MenuSeparator className="rail-tile__menu-sep" />
        <MenuItem
          className="rail-tile__menu-item"
          value="remove"
          destructive
          data-agent-hidden=""
        >
          <MenuItemIcon>
            <X size={14} aria-hidden="true" />
          </MenuItemIcon>
          Remove
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
