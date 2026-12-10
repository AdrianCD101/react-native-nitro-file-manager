import { useEffect, useEffectEvent } from "react";

import type { PickerAction } from "./usePickerRunner";

type Lifecycle = {
  prepare: () => Promise<Array<string>>;
  cleanup: () => Promise<Array<string>>;
  onLines: (lines: Array<string>) => void;
  run: (title: string, action: PickerAction) => Promise<void>;
  mounted: React.RefObject<boolean>;
};

// `prepare` runs through the serialised runner so flows can gate on its ready rows. A process
// kill never unmounts, so durable ledgers survive relaunch.
export function useFixtureLifecycle({ prepare, cleanup, onLines, run, mounted }: Lifecycle): void {
  const onMount = useEffectEvent(() => {
    void run("Prepare fixture", async () => {
      const lines = await prepare();

      if (mounted.current) {
        onLines(lines);
      }

      return lines;
    });
  });

  const onUnmount = useEffectEvent(() => {
    cleanup().catch(() => undefined);
  });

  useEffect(() => {
    onMount();

    return () => {
      onUnmount();
    };
  }, []);
}
