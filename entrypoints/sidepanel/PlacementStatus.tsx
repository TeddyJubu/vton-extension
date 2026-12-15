import { Renderer } from "@openuidev/react-lang";
import { placement } from "../../src/library";

// Lazy chunk: keeps @openuidev/react-lang + the OpenUI library out of the startup bundle.
export default function PlacementStatus({ response }: { response: string }) {
  return <Renderer library={placement} response={response} isStreaming />;
}
