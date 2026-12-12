/** How much of a person a photo shows; "full" is head to feet. */
export type Person = "none" | "partial" | "full";

/** Looks for a person in a photo, on this device. */
export function findPerson(src: string, signal?: AbortSignal) {
  const worker = new Worker(new URL("./person.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise<Person>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Person>) => resolve(data);
    worker.onerror = ({ message }) => reject(Error(message));
    signal?.addEventListener("abort", () => reject(signal.reason));
    worker.postMessage(src);
    // The model is only needed for one photo, so release its memory afterwards.
  }).finally(() => worker.terminate());
}
