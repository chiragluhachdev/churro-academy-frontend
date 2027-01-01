import { after } from "next/server";

/**
 * Work that mustn't hold up the response, such as sending an email. Vercel
 * freezes a function once it has answered, so a plain un-awaited promise can
 * be cut off halfway; `after` keeps it alive until the work is done.
 */
export function runAfterResponse(label: string, task: () => Promise<unknown>): void {
  after(async () => {
    try {
      await task();
    } catch (error) {
      console.error(`[background] ${label} failed:`, error);
    }
  });
}
