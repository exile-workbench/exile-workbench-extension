// The pobb.in content script (S33 R1, R9): wires the page's start (pages/pobbin/pobbin-page.ts) to the worker's messages, the document and the clock; an orphaned script (the extension updated under the page) answers `updated`.
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createClock } from '../adapters/clock.ts';
import { isOrphaned } from '../adapters/orphan.ts';
import { runPobbinPage } from '../pages/pobbin/pobbin-page.ts';
import { createToaster, type SendOutcome } from '../pages/pobbin/toast.ts';

export default defineContentScript({
  matches: ['https://pobb.in/*'],
  runAt: 'document_idle',
  main: async () => {
    await runPobbinPage({
      doc: document,
      location,
      toaster: createToaster(document, createClock()),
      clock: createClock(),
      send: async (message): Promise<SendOutcome> => {
        if (isOrphaned(browser.runtime)) {
          return { kind: 'updated' };
        }
        try {
          const value: unknown = await browser.runtime.sendMessage(message);
          return { kind: 'answered', value };
        } catch {
          return isOrphaned(browser.runtime) ? { kind: 'updated' } : { kind: 'unanswered' };
        }
      },
    });
  },
});
