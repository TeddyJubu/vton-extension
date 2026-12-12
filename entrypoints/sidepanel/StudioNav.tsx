import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../src/components/ui/button";
import logo from "../../src/logo.svg";
import "./StudioNav.css";

/** A small app-icon tile: `lip` is the darker edge along the bottom. */
function Tile({
  face,
  lip,
  children,
}: {
  face: string;
  lip: string;
  children: ReactNode;
}) {
  return (
    <svg className="nav-tile" viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="10" fill={lip} />
      <rect width="40" height="37.5" rx="10" fill={face} />
      {children}
    </svg>
  );
}

const modelArt = (
  <Tile face="#8fc7ee" lip="#3d8cc4">
    <path fill="#2b1d17" d="M12.5 17a7.5 8 0 0 1 15 0v9h-15z" />
    <path fill="#b9795a" d="M17.5 20h5v6h-5z" />
    <ellipse cx="20" cy="16.5" rx="5" ry="6" fill="#cf8f6e" />
    <path
      fill="#f4f8fb"
      d="M8 37.5C8 29 12.5 25.5 17 25a3.2 3 0 0 0 6 0c4.5.5 9 4 9 12.5z"
    />
  </Tile>
);
const itemArt = (
  <Tile face="#f7f7f5" lip="#c9c9c4">
    <path
      fill="#e2543f"
      d="M15 9.5 6.5 14l3.2 6.3 3.3-1.5V30h14V18.8l3.3 1.5L33.5 14 25 9.5c-1 2.6-3 3.8-5 3.8s-4-1.2-5-3.8z"
    />
    <path fill="#b93c2a" d="M13 27.5h14V30H13z" />
  </Tile>
);
const commentArt = (
  <Tile face="#d978ad" lip="#a44a7d">
    <path
      fill="#fff"
      d="M12 9h16a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H19l-6 5.5V26h-1a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4z"
    />
    <path
      stroke="#d978ad"
      strokeWidth="2.4"
      strokeLinecap="round"
      d="M13.5 15h13M13.5 20h8"
    />
  </Tile>
);
const editsArt = (
  <Tile face="#15a064" lip="#0b7346">
    <rect
      x="8"
      y="9"
      width="15"
      height="20"
      rx="2.5"
      fill="#8fdcb7"
      transform="rotate(-9 15.5 19)"
    />
    <rect
      x="15"
      y="9"
      width="16"
      height="21"
      rx="2.5"
      fill="#fff"
      transform="rotate(6 23 19.5)"
    />
    <path
      fill="#15a064"
      d="M21.5 14h5l2.5 12h-10z"
      transform="rotate(6 23 19.5)"
    />
  </Tile>
);

export type StudioAction = {
  /** Why the action is unavailable; shown in place of its description. */
  blocked?: string;
  onSelect: () => void;
};

export function StudioNav({
  model,
  item,
  comment,
  edits,
  onPacket,
  settings,
  onSettings,
}: {
  model: StudioAction;
  item: StudioAction;
  comment: StudioAction;
  edits: StudioAction;
  onPacket: () => void;
  settings: boolean;
  onSettings: () => void;
}) {
  const actions = [
    { title: "Model", about: "Choose who to dress", art: modelArt, ...model },
    {
      title: "Packet item",
      about: "Save clothes or props",
      art: itemArt,
      ...item,
    },
    {
      title: "Comment",
      about: "Change one spot in the photo",
      art: commentArt,
      ...comment,
    },
    {
      title: "Recent edits",
      about: "Go back to an earlier look",
      art: editsArt,
      ...edits,
    },
  ];
  return (
    <header className="studio-nav">
      <h1>
        <img src={logo} alt="VTON" draggable={false} />
      </h1>
      <nav aria-label="Studio">
        <Menu>
          <MenuTrigger className="nav-link">
            Studio <ChevronDown aria-hidden="true" />
          </MenuTrigger>
          <MenuContent
            className="nav-menu"
            align="start"
            sideOffset={13}
            collisionPadding={13}
          >
            {actions.map(({ title, about, art, blocked, onSelect }) => (
              <MenuItem
                key={title}
                className="nav-item"
                label={title}
                disabled={!!blocked}
                onSelect={onSelect}
              >
                {art}
                <span>
                  <strong>{title}</strong>
                  <small>{blocked ?? about}</small>
                </span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <Button className="nav-link" onClick={onPacket}>
          Packet
        </Button>
      </nav>
      <Button
        className="nav-settings"
        aria-expanded={settings}
        onClick={onSettings}
      >
        Settings
      </Button>
    </header>
  );
}
