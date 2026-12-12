import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { z } from "zod/v4";

export const Slots = createContext<{ canvas: ReactNode; packet: ReactNode }>({
  canvas: null,
  packet: null,
});
export const InventorySlots = createContext<{
  renderPiece: (index: number) => ReactNode;
}>({ renderPiece: () => null });
const Canvas = defineComponent({
  name: "Canvas",
  description: "Model and result viewer",
  props: z.object({}),
  component: () => useContext(Slots).canvas,
});
const Packet = defineComponent({
  name: "Packet",
  description: "Local collection",
  props: z.object({}),
  component: () => useContext(Slots).packet,
});
const Studio = defineComponent({
  name: "Studio",
  description: "Workspace with a model above a packet",
  props: z.object({ children: z.array(z.union([Canvas.ref, Packet.ref])) }),
  component: ({ props, renderNode }) => <>{renderNode(props.children)}</>,
});
export const studio = createLibrary({
  root: "Studio",
  components: [Studio, Canvas, Packet],
});

const messages = {
  Analyze: "Reading the scene...",
  Wear: "Fitting the garment...",
  Carry: "Styling the accessory...",
  Seat: "Adjusting the seated pose...",
  Place: "Placing the object...",
};
const Placement = defineComponent({
  name: "Placement",
  description: "Show the chosen interaction between the subject and product",
  props: z.object({
    mode: z.enum(["Analyze", "Wear", "Carry", "Seat", "Place"]),
  }),
  component: ({ props }) => (
    <strong role="status">{messages[props.mode]}</strong>
  ),
});
export const placement = createLibrary({
  root: "Placement",
  components: [Placement],
});

const PieceList = defineComponent({
  name: "PieceList",
  description: "Renders the locally identified product rows by index.",
  props: z.object({ indices: z.array(z.number().int().nonnegative()) }),
  component: ({ props }) => {
    const { renderPiece } = useContext(InventorySlots);
    return (
      <>
        {props.indices.map((index) => (
          <Fragment key={index}>{renderPiece(index)}</Fragment>
        ))}
      </>
    );
  },
});
export const inventory = createLibrary({
  root: "PieceList",
  components: [PieceList],
});
