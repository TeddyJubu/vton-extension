import { Renderer } from "@openuidev/react-lang";
import { Download, MousePointerClick, Sparkles, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ImageCompare } from "../../src/components/arc/image-compare/image-compare";
import { Button } from "../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../src/components/ui/image-generation-loader";
import type { Item } from "../../src/images";
import { placement } from "../../src/library";
import "./Onboarding.css";
import UploadOrb from "./UploadOrb";

/** Three steps to a first try-on. The step is derived, so it can't drift from the real state. */
export function TryOnGuide({
  model,
  checking,
  items,
  selected,
  result,
  ui,
  charge,
  onUploadPhoto,
  onUploadItem,
  onSample,
  onChoose,
  onChangeItem,
  onRender,
  onCancel,
  onAnother,
  onDownload,
  onSkip,
}: {
  model: string;
  checking: boolean;
  items: Item[];
  selected: Item[];
  /** Set once the first try-on has finished. */
  result: string;
  ui: string;
  charge: string;
  onUploadPhoto: () => void;
  onUploadItem: () => void;
  onSample: () => void;
  onChoose: (item: Item) => void;
  onChangeItem: () => void;
  onRender: () => void;
  onCancel: () => void;
  onAnother: () => void;
  onDownload: () => void;
  onSkip: () => void;
}) {
  const step = !model ? 1 : !selected.length ? 2 : 3;
  const title = useRef<HTMLHeadingElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    title.current?.focus();
  }, [step, result]);

  if (result)
    return (
      <section className="onboarding guide" aria-labelledby="guide-title">
        <h2 id="guide-title" ref={title} tabIndex={-1}>
          Here’s your look
        </h2>
        <div className="guide__result">
          <ImageCompare
            before={<img src={model} alt="Your photo" draggable={false} />}
            after={<img src={result} alt="Your new look" draggable={false} />}
            labels={["Before", "After"]}
            label="Compare before and after"
            aspectRatio="4 / 5"
          />
        </div>
        <div className="onboarding__actions">
          <Button className="primary" onClick={onAnother}>
            Try something else on
          </Button>
          <a
            className="secondary"
            href={result}
            download="vton-look"
            onClick={onDownload}
          >
            <Download aria-hidden="true" /> Download
          </a>
          <Button className="text-button" onClick={onSkip}>
            Open the full studio
          </Button>
        </div>
      </section>
    );

  return (
    <section className="onboarding guide" aria-labelledby="guide-title">
      <header>
        <div
          className="guide__progress"
          role="progressbar"
          aria-label="Your first try-on"
          aria-valuemin={1}
          aria-valuemax={3}
          aria-valuenow={step}
          aria-valuetext={`Step ${step} of 3`}
        >
          {[1, 2, 3].map((n) => (
            <i key={n} data-on={n <= step || undefined} />
          ))}
        </div>
        <small>Step {step} of 3</small>
        <h2 id="guide-title" ref={title} tabIndex={-1}>
          {step === 1
            ? "Add a photo of you"
            : step === 2
              ? "Pick something to wear"
              : "Ready to try it on"}
        </h2>
      </header>

      {step === 1 && (
        <>
          <Button
            className="drop-well guide__drop"
            disabled={checking}
            onClick={onUploadPhoto}
          >
            <UploadOrb />
            <span className="drop-title" aria-live="polite">
              {checking ? "Checking your photo…" : "Choose a photo"}
            </span>
            <span className="drop-instruction">or drop one here</span>
          </Button>
          <p>
            Head to toe with your face showing works best. Your photo stays on
            this device until you press Try it on.
          </p>
        </>
      )}

      {step === 2 && (
        <>
          {items.length > 0 && (
            <div className="guide__saved" role="group" aria-label="Saved items">
              {items.slice(0, 6).map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Wear saved item ${index + 1}`}
                  onClick={() => onChoose(item)}
                >
                  <img src={item.src} alt="" draggable={false} />
                </button>
              ))}
            </div>
          )}
          <button type="button" className="guide__option" onClick={onSample}>
            <img src="/sample-dress.jpg" alt="" draggable={false} />
            <span>
              <strong>Use our sample dress</strong>
              <small>The quickest way to see how it works</small>
            </span>
          </button>
          <button
            type="button"
            className="guide__option"
            onClick={onUploadItem}
          >
            <span className="guide__icon">
              <Upload aria-hidden="true" />
            </span>
            <span>
              <strong>Upload a picture</strong>
              <small>Clothes, shoes or a bag</small>
            </span>
          </button>
          <button
            type="button"
            className="guide__option"
            aria-expanded={helpOpen}
            aria-controls="guide-web-help"
            onClick={() => setHelpOpen((open) => !open)}
          >
            <span className="guide__icon">
              <MousePointerClick aria-hidden="true" />
            </span>
            <span>
              <strong>Take it from any shop</strong>
              <small>Right-click a picture on a website</small>
            </span>
          </button>
          <ol id="guide-web-help" className="guide__help" hidden={!helpOpen}>
            <li>Open a shop in this window. This panel stays open.</li>
            <li>Right-click a picture of something you like.</li>
            <li>
              Choose <b>VTON — Fitting Room</b>, then <b>Try this on</b>.
            </li>
            <li>
              If this panel asks to use the picture, press <b>Allow</b>.
            </li>
          </ol>
        </>
      )}

      {step === 3 && (
        <>
          <div className="guide__pair">
            <figure>
              <img src={model} alt="Your photo" draggable={false} />
              <Button
                className="text-button"
                disabled={!!ui || checking}
                onClick={onUploadPhoto}
              >
                {checking ? "Checking…" : "Change photo"}
              </Button>
            </figure>
            <figure>
              <img
                src={selected[0]!.src}
                alt="Item to try on"
                draggable={false}
              />
              {selected.length > 1 && (
                <span className="guide__more">+{selected.length - 1}</span>
              )}
              <Button
                className="text-button"
                disabled={!!ui}
                onClick={onChangeItem}
              >
                Change item
              </Button>
            </figure>
            {ui && (
              <div className="processing">
                <HalftoneGlassSquircle
                  className="scene-loader"
                  dotScale={19}
                  interactive
                />
                <Renderer library={placement} response={ui} isStreaming />
                <small>This can take a minute or two.</small>
                <Button onClick={onCancel}>Cancel</Button>
              </div>
            )}
          </div>
          {!ui && (
            <div className="onboarding__actions">
              <Button
                className="primary"
                disabled={checking}
                data-agent-confirm={charge}
                onClick={onRender}
              >
                <Sparkles aria-hidden="true" /> Try it on
              </Button>
            </div>
          )}
          {!ui && <p className="guide__charge">{charge}</p>}
        </>
      )}

      {!ui && (
        <Button className="text-button guide__skip" onClick={onSkip}>
          Skip the guide
        </Button>
      )}
    </section>
  );
}
