import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Toggle } from "@ui-sdk/react/toggle";
import { Moon, Palette, Sun, X } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../src/components/ui/button";
import { smoothHeight } from "../../src/smooth";
import type { StudioThemeConfig } from "../../src/theme";
import { ApiSettings } from "./ApiSettings";

export function SettingsSheet({
  open,
  onOpenChange,
  disabled,
  theme,
  onApplyTheme,
  onOpenPaletteTool,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled: boolean;
  theme: StudioThemeConfig;
  onApplyTheme: (next: StudioThemeConfig) => void;
  onOpenPaletteTool: () => void;
}) {
  const isDark = theme.mode === "dark";
  const palettePending = useRef(false);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(next) => {
        // Let Settings finish restoring focus before opening the next dialog.
        if (!next && palettePending.current) onOpenPaletteTool();
        palettePending.current = false;
      }}
    >
      <DialogBackdrop className="sheet-backdrop" />
      <DialogContent ref={smoothHeight} className="settings-sheet" inert={!open} aria-label="Settings">
        <div className="sheet-grab" aria-hidden="true" />
        <div className="settings-sheet__head">
          <div>
            <DialogTitle className="settings-sheet__title">Settings</DialogTitle>
            <DialogDescription className="settings-sheet__sub">
              Appearance and API keys
            </DialogDescription>
          </div>
          <DialogClose
            className="sheet-close-btn"
            aria-label="Close settings"
          >
            <X size={15} aria-hidden="true" />
          </DialogClose>
        </div>

        <section className="settings-appearance" aria-label="Appearance">
          <div className="settings-appearance__row">
            <div>
              <strong>Appearance</strong>
              <p className="settings-appearance__meta">
                {theme.label ?? (isDark ? "Dark mode" : "Light mode")}
              </p>
            </div>
            <Toggle
              className="mode-toggle"
              pressed={isDark}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              onPressedChange={(pressed) =>
                onApplyTheme({
                  ...theme,
                  mode: pressed ? "dark" : "light",
                })
              }
            >
              {isDark ? (
                <>
                  <Moon size={13} aria-hidden="true" /> Dark
                </>
              ) : (
                <>
                  <Sun size={13} aria-hidden="true" /> Light
                </>
              )}
            </Toggle>
          </div>
          <Button
            type="button"
            className="settings-palette-btn"
            onClick={() => {
              palettePending.current = true;
              onOpenChange(false);
            }}
          >
            <Palette size={14} aria-hidden="true" /> Customize colors
          </Button>
        </section>

        <ApiSettings disabled={disabled} />
      </DialogContent>
    </Dialog>
  );
}
