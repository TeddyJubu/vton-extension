import { HalftoneGlassSquircle } from "./image-generation-loader";

export default function HalftoneGlassSquircleDemo() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground">
      <HalftoneGlassSquircle size="lg" interactive />
    </div>
  );
}
