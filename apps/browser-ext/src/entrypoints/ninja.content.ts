// The poe.ninja PoE1 economy content script (S33 R13, R18, R19): wires the page's button and modal (pages/ninja/button.ts) to the worker's messages, the document, the clock and the clipboard; it reads no storage and no cookie, and sends nothing to poe.ninja.
import { ExtMessageSchema } from '@exile-workbench/contracts/browser-ext';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createClock } from '../adapters/clock.ts';
import { isOrphaned } from '../adapters/orphan.ts';
import { runNinjaPage } from '../pages/ninja/button.ts';
import type { SendOutcome } from '../pages/pobbin/toast.ts';

export default defineContentScript({
  matches: ['https://poe.ninja/poe1/economy/*'],
  runAt: 'document_idle',
  main: () => {
    runNinjaPage({
      doc: document,
      location,
      win: window,
      clock: createClock(),
      copy: async (text) => {
        await navigator.clipboard.writeText(text);
      },
      send: async (message): Promise<SendOutcome> => {
        if (isOrphaned(browser.runtime)) {
          return { kind: 'updated' };
        }
        // Every outgoing message passes the worker's own schema first (S32 R14).
        const checked = ExtMessageSchema.safeParse(message);
        if (!checked.success) {
          return { kind: 'unanswered' };
        }
        try {
          const value: unknown = await browser.runtime.sendMessage(checked.data);
          return { kind: 'answered', value };
        } catch {
          return isOrphaned(browser.runtime) ? { kind: 'updated' } : { kind: 'unanswered' };
        }
      },
    });
  },
});
